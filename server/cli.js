#!/usr/bin/env node
"use strict";
const { parseArgs } = require("node:util");
const { createProxy } = require("./waf.js");
const Shatterwall = require("../src/engine.js");

const HELP = `Shatterwall: a small rule-based web application firewall for learning

  node server/cli.js proxy --target http://localhost:3000 [options]
  node server/cli.js scan "text to check" [--mode strict]

Proxy options
  --target <url>     the app to protect (required)
  --port <number>    port to listen on (8080)
  --host <address>   address to listen on (127.0.0.1)
  --mode <name>      balanced or strict (balanced)
  --monitor          log attacks but do not block them
  --trust-proxy      read the client address from X-Forwarded-For
  --quiet            log only blocked and rejected requests

The log is one JSON object per line on standard output.
`;

function fail(message) { console.error("Error: " + message + "\n\n" + HELP); process.exit(2); }

let args;
try {
  args = parseArgs({ allowPositionals: true, options: {
    target: { type: "string" }, port: { type: "string", default: "8080" }, host: { type: "string", default: "127.0.0.1" }, mode: { type: "string", default: "balanced" },
    monitor: { type: "boolean" }, "trust-proxy": { type: "boolean" }, quiet: { type: "boolean" }, help: { type: "boolean", short: "h" }
  } });
} catch (e) { fail(e.message); }
const { values: v, positionals: [command, text] } = args;

if (v.help || !command) { console.log(HELP); process.exit(0); }
if (!Shatterwall.THRESHOLDS[v.mode]) fail("--mode must be balanced or strict");

if (command === "scan") {
  if (text === undefined) fail("scan needs some text");
  const r = Shatterwall.analyse(text, v.mode);
  console.log((r.blocked ? "BLOCKED" : "ALLOWED") + "  score " + r.score + ", limit " + r.threshold);
  if (r.steps.length) console.log("decoded  " + r.text);
  r.hits.forEach(h => console.log("  +" + h.points + "  " + h.id.padEnd(9) + h.why));
  process.exit(r.blocked ? 1 : 0);
} else if (command === "proxy") {
  if (!v.target) fail("proxy needs --target");
  const port = Number(v.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) fail("--port must be a number from 0 to 65535");
  let server;
  try {
    server = createProxy({ target: v.target, mode: v.mode, monitor: v.monitor, trustProxy: v["trust-proxy"],
      onEvent: e => { if (!v.quiet || e.action !== "allowed") console.log(JSON.stringify(e)); } });
  } catch (e) { fail(e.message); }
  server.on("error", e => { console.error("Error: " + e.message); process.exit(1); });
  server.listen(port, v.host, () => console.error("Shatterwall (" + v.mode + (v.monitor ? ", monitor only" : "") + ") is protecting " + v.target + " at http://" + v.host + ":" + server.address().port));
} else fail("unknown command " + command);
