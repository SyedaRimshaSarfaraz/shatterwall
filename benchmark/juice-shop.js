/*
 * A reproducible test of Shatterwall against OWASP Juice Shop, a deliberately
 * vulnerable practice application (https://github.com/juice-shop/juice-shop).
 *
 * It sends the same request twice: once straight to Juice Shop, to confirm the
 * attack really works, and once through Shatterwall's proxy, to see the verdict.
 * The proxy runs in monitor mode, so every request still reaches the app and is
 * only logged, never blocked. Nothing here is specific to Juice Shop's own rules.
 *
 * Setup (two terminals):
 *   1. Download and start Juice Shop on port 3100 (see docs/juice-shop-test.md).
 *   2. MONITOR=1 TARGET=http://127.0.0.1:3100 node server/cli.js ... is not used here;
 *      instead this script starts its own monitoring proxy on port 8090.
 *
 * Run:   node benchmark/juice-shop.js            (expects Juice Shop on :3100)
 *        APP=http://host:port node benchmark/juice-shop.js
 */
"use strict";
const { createProxy } = require("../server/waf.js");

const APP = process.env.APP || "http://127.0.0.1:3100";
const PORT = 8090, VIA = "http://127.0.0.1:" + PORT;
const COLS = "id,email,password,'4','5','6','7','8','9','10'"; // Juice Shop's Products table has 10 columns

// worksOnBareApp(text, status, location) decides whether the raw attack achieved its goal.
const ATTACKS = [
  { name: "Login bypass (sign in as an admin)", cat: "SQL Injection", method: "POST", path: "/rest/user/login", json: { email: "' OR 1=1--", password: "x" },
    works: (t, s) => s === 200 && /authentication/.test(t) },
  { name: "Log in as a named user", cat: "SQL Injection", method: "POST", path: "/rest/user/login", json: { email: "admin@juice-sh.op'--", password: "x" },
    works: (t, s) => s === 200 && /authentication/.test(t) },
  { name: "Steal every user's credentials (UNION)", cat: "SQL Injection", method: "GET",
    path: "/rest/products/search?q=x'))%20UNION%20SELECT%20" + encodeURIComponent(COLS) + "%20FROM%20Users--", works: t => /\$2[aby]\$|[0-9a-f]{32}/.test(t) },
  { name: "Dump the database schema (UNION)", cat: "SQL Injection", method: "GET",
    path: "/rest/products/search?q=x'))%20UNION%20SELECT%20sql,'2','3','4','5','6','7','8','9','10'%20FROM%20sqlite_master--", works: t => /CREATE TABLE/i.test(t) },
  { name: "Update every product review at once", cat: "NoSQL Injection", method: "PATCH", path: "/rest/products/reviews", auth: true, json: { id: { $ne: -1 }, message: "owned" },
    works: (t, s) => s < 400 && /modified|nModified|ok/i.test(t) },
  { name: "Make the server sleep", cat: "NoSQL Injection", method: "GET", path: "/rest/products/sleep(200)/reviews", works: (t, s) => s < 500 },
  { name: "Reflected XSS", cat: "Cross-Site Scripting", method: "GET", path: "/rest/track-order/" + encodeURIComponent('<iframe src="javascript:alert(`xss`)">'),
    works: t => /<iframe src=.{0,2}javascript/i.test(t) },
  { name: "Read a sensitive backup (poison null byte)", cat: "Path Traversal", method: "GET", path: "/ftp/coupons_2013.md.bak%2500.md",
    works: (t, s) => s === 200 && t.length > 50 },
  { name: "Climb out of the web root", cat: "Path Traversal", method: "GET", path: "/ftp/..%2f..%2f..%2fetc%2fpasswd", works: t => /root:.*:0:0:/.test(t) },
  { name: "Open redirect (allowlist bypass)", cat: "Request Forgery", method: "GET", path: "/redirect?to=https://evil.example/phish%3Fx=https://github.com/juice-shop/juice-shop",
    works: (t, s, loc) => s >= 300 && s < 400 && /evil\.example/.test(loc || "") },
  { name: "Scanner traffic (sqlmap User-Agent)", cat: "Attack Tool", method: "GET", path: "/rest/products/search?q=test", headers: { "user-agent": "sqlmap/1.8.3#stable (https://sqlmap.org)" },
    works: (t, s) => s < 400 }
];

async function send(base, a, token) {
  const headers = { ...(a.json ? { "content-type": "application/json" } : {}), ...(a.headers || {}), ...(a.auth && token ? { authorization: "Bearer " + token } : {}) };
  const r = await fetch(base + a.path, { method: a.method, headers, redirect: "manual", body: a.json ? JSON.stringify(a.json) : undefined });
  return { status: r.status, location: r.headers.get("location"), text: (await r.text()).slice(0, 30000) };
}

(async () => {
  const events = [];
  const proxy = createProxy({ target: APP, monitor: true, maxBody: 20 * 1024 * 1024, onEvent: e => events.push(e) });
  await new Promise((ok, no) => proxy.listen(PORT, "127.0.0.1", ok).on("error", no));
  let token = null;
  try {
    const r = await send(APP, { method: "POST", path: "/rest/user/login", json: { email: "jim@juice-sh.op", password: "ncc-1701" } });
    token = JSON.parse(r.text).authentication.token; // a built-in demo user, for the tests that need to be signed in
  } catch { console.error("Could not sign in a demo user; is Juice Shop running on " + APP + " ?"); }

  const results = [];
  for (const a of ATTACKS) {
    let works = false, bareStatus = "-";
    try { const d = await send(APP, a, token); bareStatus = d.status; works = !!a.works(d.text, d.status, d.location); } catch {}
    const before = events.length;
    try { await send(VIA, a, token); } catch {}
    const e = events[before] || {};
    const blocked = e.action === "would-block" || e.action === "rejected";
    results.push({ attack: a.name, category: a.cat, worksOnBareApp: works || [200, 302].includes(bareStatus), bareStatus, wafBlocks: blocked, score: e.score ?? 0, rules: e.rules || [] });
  }
  proxy.close();

  const real = results.filter(r => r.worksOnBareApp);
  const blocked = real.filter(r => r.wafBlocks);
  console.log("\nAttack".padEnd(44) + "Works on app   Shatterwall");
  for (const r of results) console.log("  " + r.attack.padEnd(42) + (r.worksOnBareApp ? "yes" : "no ").padEnd(13) + "  " + (r.wafBlocks ? "BLOCKED (" + r.score + ")  " + r.rules.join(", ") : "allowed"));
  console.log("\nOf " + real.length + " attacks that work on the bare app, Shatterwall blocks " + blocked.length + ".");
  require("fs").writeFileSync(__dirname + "/juice-shop-results.json", JSON.stringify(results, null, 1) + "\n");
})();
