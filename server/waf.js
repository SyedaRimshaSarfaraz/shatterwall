/*
 * Shatterwall for Node servers. No dependencies.
 *
 *   createShield(options)  middleware: (req, res, next) for http, Express or Connect.
 *                          Install it first. It fills req.body and req.rawBody.
 *   createProxy(options)   reverse proxy: puts the shield in front of any HTTP app
 *
 * Both use the same rules as the web page (src/engine.js).
 */
"use strict";
const http = require("node:http");
const https = require("node:https");
const { randomUUID } = require("node:crypto");
const Shatterwall = require("../src/engine.js");

const DEFAULTS = {
  mode: "balanced",          // "balanced" blocks at 5 points, "strict" at 3
  monitor: false,            // true: log what would be blocked, but let it through
  maxBody: 1024 * 1024,      // bytes; larger bodies get 413
  bodyTimeout: 30000,        // ms to receive the whole body
  strikes: 5,                // this many blocked requests ...
  strikeWindow: 60000,       // ... within this many ms ...
  banTime: 300000,           // ... bans the address for this long. strikes: 0 turns bans off
  trustProxy: false,         // true: take the client address from X-Forwarded-For
  onEvent: null              // function(event), called for every decision
};
const HEADERS = ["user-agent", "referer", "x-forwarded-for", "x-forwarded-host", "x-original-url", "x-rewrite-url", "x-api-version"];
const SECRET = /pass(?:word|wd)?|secret|token|api[-_]?key|authorization|card|cvv|\bpin\b|session|sid\b/i;
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "expect"]);
const CHUNK = Shatterwall.MAX_LENGTH, OVERLAP = 256, MAX_FIELDS = 2000, MAX_DEPTH = 32, MAX_CLIENTS = 10000;

class Reject extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* Checks one value. Long values are read in overlapping pieces, so size cannot hide an attack. */
function check(value, mode, where) {
  if (value.length <= CHUNK) return Shatterwall.analyse(value, mode, where);
  let worst = null;
  for (let i = 0; i < value.length; i += CHUNK - OVERLAP) {
    const r = Shatterwall.analyse(value.slice(i, i + CHUNK), mode, where);
    if (!worst || r.score > worst.score) worst = r;
  }
  return worst;
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/* Turns a request into a flat list of { place, name, value }. */
function collect(req, body) {
  const out = [];
  const add = (place, name, value) => {
    if (out.length >= MAX_FIELDS) throw new Reject(413, "Too many fields");
    out.push({ place, name: String(name), value: String(value) });
  };
  const pairs = (place, text) => new URLSearchParams(text).forEach((value, name) => { add(place, name, value); add(place + " name", name, name); });

  const cut = req.url.indexOf("?");
  add("path", "path", safeDecode(cut < 0 ? req.url : req.url.slice(0, cut)));
  if (cut >= 0) pairs("query", req.url.slice(cut + 1));
  HEADERS.forEach(h => { if (req.headers[h]) add("header", h, req.headers[h]); });
  String(req.headers.cookie || "").split(/;\s*/).filter(Boolean).forEach(c => {
    const eq = c.indexOf("=");
    add("cookie", eq < 0 ? c : c.slice(0, eq), eq < 0 ? c : c.slice(eq + 1));
  });

  if (body.length) {
    const type = String(req.headers["content-type"] || "").toLowerCase(), text = body.toString("utf8");
    if (type.includes("json")) {
      let data;
      try { data = JSON.parse(text); } catch { throw new Reject(400, "Body is not valid JSON"); }
      const walk = (v, name, depth) => {
        if (depth > MAX_DEPTH) throw new Reject(413, "JSON is nested too deeply");
        if (v && typeof v === "object") {
          for (const [key, child] of Object.entries(v)) {
            // Written as "key": so rules that look for operators such as "$ne": can see it
            if (!Array.isArray(v)) add("body name", key, JSON.stringify(key) + ":");
            walk(child, key, depth + 1);
          }
        } else if (typeof v === "string") add("body", name, v);
      };
      walk(data, "json", 0);
    } else if (type.includes("multipart/form-data")) multipart(type, req, body, add);
    else if (type.includes("x-www-form-urlencoded")) pairs("body", text);
    else add("body", "body", text);
  }
  return out;
}

/* Reads field names, text fields and file names. The contents of uploaded files are not checked. */
function multipart(type, req, body, add) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(req.headers["content-type"]);
  if (!m) throw new Reject(400, "Multipart body has no boundary");
  body.toString("utf8").split("--" + (m[1] || m[2])).slice(1).forEach(part => {
    const gap = part.indexOf("\r\n\r\n");
    if (gap < 0) return;
    const head = part.slice(0, gap), name = /[;\s]name="([^"]*)"/i.exec(head), file = /filename\*?=(?:"([^"]*)"|([^;\r\n]+))/i.exec(head);
    const label = name ? name[1] : "part";
    add("body name", label, label);
    if (file) add("body", label + " file name", file[1] || file[2] || "");
    else add("body", label, part.slice(gap + 4).replace(/\r\n$/, ""));
  });
}

function readBody(req, max, timeout) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"]) > max) return reject(new Reject(413, "Body is too large"));
    const parts = [];
    let size = 0;
    const timer = setTimeout(() => done(new Reject(408, "Body took too long")), timeout);
    const onData = c => { size += c.length; if (size > max) done(new Reject(413, "Body is too large")); else parts.push(c); };
    const onEnd = () => done(null);
    const onError = () => done(new Reject(400, "Request was cut off"));
    function done(err) {
      clearTimeout(timer);
      req.off("data", onData).off("end", onEnd).off("aborted", onError);
      if (err) reject(err); else resolve(Buffer.concat(parts));
    }
    req.on("data", onData).on("end", onEnd).on("error", onError).on("aborted", onError);
  });
}

/* Counts blocked requests per address and bans repeat offenders. Memory use is capped. */
function banList(o) {
  const clients = new Map();
  return {
    banned(ip) { const c = clients.get(ip); return !!c && c.until > Date.now(); },
    strike(ip) {
      if (!o.strikes) return false;
      const now = Date.now(), c = clients.get(ip) || { times: [], until: 0 };
      c.times = c.times.filter(t => now - t < o.strikeWindow).concat(now);
      if (c.times.length >= o.strikes) { c.until = now + o.banTime; c.times = []; }
      clients.delete(ip); clients.set(ip, c);
      if (clients.size > MAX_CLIENTS) clients.delete(clients.keys().next().value);
      return c.until > now;
    }
  };
}

/* JSON and form bodies become objects. Anything else stays a Buffer. */
function parsed(req, body) {
  const type = String(req.headers["content-type"] || "").toLowerCase();
  if (type.includes("json")) return JSON.parse(body.toString("utf8"));
  if (!type.includes("x-www-form-urlencoded")) return body;
  const out = {};
  new URLSearchParams(body.toString("utf8")).forEach((v, k) => { out[k] = Object.hasOwn(out, k) ? [].concat(out[k], v) : v; });
  return out;
}

function refuse(res, status, id, message, close) {
  const body = JSON.stringify({ error: message, request: id }) + "\n";
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body), "cache-control": "no-store", "x-request-id": id, ...(close ? { connection: "close" } : {}) });
  res.end(body);
}

function createShield(options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!Shatterwall.THRESHOLDS[o.mode]) throw new Error("mode must be one of: " + Object.keys(Shatterwall.THRESHOLDS).join(", "));
  const bans = banList(o);

  return async function shield(req, res, next) {
    const id = randomUUID(), started = process.hrtime.bigint();
    const forwarded = o.trustProxy && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
    const ip = forwarded || req.socket.remoteAddress || "unknown";
    const report = (action, more) => {
      if (!o.onEvent) return;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      // The query string can hold secrets, so only the path is logged
      o.onEvent({ time: new Date().toISOString(), id, action, ip, method: req.method, path: req.url.split("?")[0].slice(0, 200), ms: Math.round(ms * 100) / 100, ...more });
    };

    if (!o.monitor && bans.banned(ip)) { report("banned"); return refuse(res, 403, id, "Too many blocked requests. Try again later.", true); }
    let body, worst = null;
    try {
      const coding = req.headers["content-encoding"];
      if (coding && coding.toLowerCase() !== "identity") throw new Reject(415, "Compressed request bodies are not accepted");
      // body-parser may already have read the stream, so the shield must be installed first
      if (req.readableEnded) throw new Error("Install the shield before any body parser");
      body = await readBody(req, o.maxBody, o.bodyTimeout);
      for (const f of collect(req, body)) {
        const r = check(f.value, o.mode, f.place === "header" ? f.name : undefined);
        if (r.score && (!worst || r.score > worst.r.score)) worst = { f, r };
      }
    } catch (e) {
      if (!(e instanceof Reject)) return next(e);
      report("rejected", { status: e.status, reason: e.message });
      return refuse(res, e.status, id, e.message, true);
    }

    const blocked = !!worst && worst.r.blocked;
    const detail = worst ? {
      score: worst.r.score, limit: worst.r.threshold, category: worst.r.category, where: worst.f.place + ":" + worst.f.name.slice(0, 60),
      rules: worst.r.hits.map(h => h.id), sample: SECRET.test(worst.f.name) ? "[hidden]" : worst.r.raw.slice(0, 120)
    } : { score: 0 };
    if (blocked && !o.monitor) {
      const banned = bans.strike(ip);
      report("blocked", { ...detail, ...(banned ? { banned: true } : {}) });
      return refuse(res, 403, id, "Request blocked by Shatterwall", false);
    }
    report(blocked ? "would-block" : "allowed", detail);
    req.shatterwall = { id, ip, score: detail.score };
    req.rawBody = body;
    // The stream has been used up, so hand the body over the way body-parser does
    if (body.length) { req.body = parsed(req, body); req._body = true; }
    return next();
  };
}

function createProxy(options) {
  const target = new URL(options.target);
  if (!/^https?:$/.test(target.protocol)) throw new Error("target must be an http or https address");
  const shield = createShield(options), client = target.protocol === "https:" ? https : http;
  const keep = headers => {
    const named = String(headers.connection || "").toLowerCase().split(/,\s*/);
    return Object.fromEntries(Object.entries(headers).filter(([k]) => !HOP.has(k) && !named.includes(k)));
  };

  const server = http.createServer((req, res) => {
    shield(req, res, err => {
      if (err) return refuse(res, 500, randomUUID(), "The shield could not check this request", true);
      if (!req.url.startsWith("/")) return refuse(res, 400, req.shatterwall.id, "Bad request address", true);
      const headers = keep(req.headers);
      const chain = options.trustProxy && req.headers["x-forwarded-for"] ? req.headers["x-forwarded-for"] + ", " : "";
      headers["x-forwarded-for"] = chain + req.socket.remoteAddress;
      headers["x-request-id"] = req.shatterwall.id;
      if (req.rawBody.length || req.headers["content-length"]) headers["content-length"] = req.rawBody.length;
      const out = client.request({ protocol: target.protocol, hostname: target.hostname.replace(/^\[|\]$/g, ""), port: target.port, method: req.method, path: req.url, headers, timeout: 30000 }, reply => {
        res.writeHead(reply.statusCode, { ...keep(reply.headers), "x-request-id": req.shatterwall.id });
        reply.on("error", () => res.destroy());
        reply.pipe(res);
      });
      out.on("timeout", () => out.destroy(new Error("timeout")));
      out.on("error", () => { if (res.headersSent) res.destroy(); else refuse(res, 502, req.shatterwall.id, "The app behind the shield did not answer", false); });
      res.on("close", () => out.destroy());
      out.end(req.rawBody);
    });
  });
  // WebSocket traffic cannot be inspected, so it is refused instead of passed on unchecked
  server.on("upgrade", (req, socket) => socket.end("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"));
  return server;
}

module.exports = { createShield, createProxy };
