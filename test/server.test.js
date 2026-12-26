"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const { createShield, createProxy } = require("../server/waf.js");
const { createBank } = require("../examples/vulnerable-bank.js");

const listen = server => new Promise(ok => server.listen(0, "127.0.0.1", () => ok("http://127.0.0.1:" + server.address().port)));
const login = (base, username, password = "x") => fetch(base + "/login", { method: "POST", body: new URLSearchParams({ username, password }) });

/* Starts an app behind the shield and closes both when the test ends. */
async function setup(t, options = {}, app = createBank()) {
  const events = [], direct = await listen(app);
  const proxy = createProxy({ target: direct, strikes: 0, onEvent: e => events.push(e), ...options }), base = await listen(proxy);
  t.after(() => [app, proxy].forEach(s => { s.closeAllConnections(); s.close(); }));
  return { direct, base, events };
}
const echo = () => http.createServer((req, res) => {
  const parts = [];
  req.on("data", c => parts.push(c)).on("end", () => res.end(JSON.stringify({ url: req.url, headers: req.headers, body: Buffer.concat(parts).toString() })));
});

test("SQL injection works on the bare bank and is blocked behind the shield", async t => {
  const { direct, base, events } = await setup(t);
  assert.match(await (await login(direct, "admin'--")).text(), /Welcome, admin/);
  const r = await login(base, "admin'--");
  assert.equal(r.status, 403);
  assert.equal((await r.json()).request, events[0].id);
  assert.ok(events[0].rules.includes("SQL-105"));
});
test("a correct login still works", async t => {
  const { base } = await setup(t);
  assert.match(await (await login(base, "ali", "demo-pass")).text(), /Welcome, ali/);
});
test("a known bypass gets through, as documented", async t => {
  const { base } = await setup(t);
  assert.match(await (await login(base, "' OR true OR '")).text(), /Welcome, admin/);
});
test("path traversal and XSS in the query are blocked", async t => {
  const { direct, base } = await setup(t);
  assert.match(await (await fetch(direct + "/statement?file=../../../etc/passwd")).text(), /made-up/);
  assert.equal((await fetch(base + "/statement?file=..%2f..%2f..%2fetc%2fpasswd")).status, 403);
  assert.equal((await fetch(base + "/search?q=%3Cscript%3Ealert(1)%3C/script%3E")).status, 403);
  assert.equal((await fetch(base + "/statement?file=march.txt")).status, 200);
});
test("headers, cookies, paths and field names are checked", async t => {
  const { base } = await setup(t);
  assert.equal((await fetch(base, { headers: { "user-agent": "sqlmap/1.7" } })).status, 403);
  assert.equal((await fetch(base, { headers: { "x-api-version": "${jndi:ldap://x/a}" } })).status, 403);
  assert.equal((await fetch(base, { headers: { cookie: "theme=<script>alert(1)</script>" } })).status, 403);
  assert.equal((await fetch(base + "/a/%3Cscript%3E")).status, 403);
  assert.equal((await fetch(base + "/?__proto__[admin]=1")).status, 403);
});
test("JSON values, nested values and operator keys are checked", async t => {
  const { base } = await setup(t, {}, echo());
  const post = body => fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body });
  assert.equal((await post('{"a":{"b":["\' OR 1=1 --"]}}')).status, 403);
  assert.equal((await post('{"user":{"$ne":null}}')).status, 403);
  assert.equal((await post("{broken")).status, 400);
  assert.equal((await post('{"a":'.repeat(40) + "1" + "}".repeat(40))).status, 413);
  const good = '{"name":"O\'Brien","n":[1,2]}';
  assert.equal((await (await post(good)).json()).body, good);
});
test("multipart fields and file names are checked", async t => {
  const { base } = await setup(t, {}, echo());
  const send = (value, file) => { const f = new FormData(); f.set("note", value); f.set("doc", new Blob(["x"]), file); return fetch(base, { method: "POST", body: f }); };
  assert.equal((await send("hello", "a.txt")).status, 200);
  assert.equal((await send("<script>alert(1)</script>", "a.txt")).status, 403);
  assert.equal((await send("hello", "../../../etc/passwd")).status, 403);
});
test("an attack cannot hide behind padding", async t => {
  const { base } = await setup(t);
  for (const pad of [4090, 9000, 50000]) assert.equal((await login(base, "a".repeat(pad) + "' OR 1=1 --")).status, 403, "padding " + pad);
});
test("large, compressed and unfinished bodies are refused", async t => {
  const { base } = await setup(t, { maxBody: 1000, bodyTimeout: 100 });
  assert.equal((await fetch(base, { method: "POST", body: "a".repeat(2000) })).status, 413);
  assert.equal((await fetch(base, { method: "POST", headers: { "content-encoding": "gzip" }, body: "x" })).status, 415);
  const reply = await new Promise((ok, no) => {
    const s = net.connect(new URL(base).port, "127.0.0.1", () => s.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\nabc"));
    s.once("data", d => { ok(d.toString()); s.destroy(); }).on("error", no);
  });
  assert.match(reply, /^HTTP\/1\.1 408/);
});
test("repeat offenders are banned, then let back in", async t => {
  const { base, events } = await setup(t, { strikes: 2, banTime: 300 });
  await login(base, "admin'--"); await login(base, "admin'--");
  assert.equal((await fetch(base)).status, 403);
  assert.equal(events.at(-1).action, "banned");
  await new Promise(ok => setTimeout(ok, 350));
  assert.equal((await fetch(base)).status, 200);
});
test("monitor mode logs but does not block", async t => {
  const { base, events } = await setup(t, { monitor: true });
  assert.equal((await login(base, "admin'--")).status, 200);
  assert.equal(events[0].action, "would-block");
});
test("secrets are kept out of the log", async t => {
  const { base, events } = await setup(t);
  await login(base, "ali", "hunter2' OR 1=1 --");
  await fetch(base + "/?token=abc123");
  assert.ok(!/hunter2|abc123/.test(JSON.stringify(events)));
});
test("the client address cannot be faked unless the proxy is trusted", async t => {
  const a = await setup(t, {}, echo()), b = await setup(t, { trustProxy: true }, echo());
  const headers = { "x-forwarded-for": "203.0.113.9" };
  assert.equal((await (await fetch(a.base, { headers })).json()).headers["x-forwarded-for"], "127.0.0.1");
  assert.equal(a.events[0].ip, "127.0.0.1");
  await fetch(b.base, { headers });
  assert.equal(b.events[0].ip, "203.0.113.9");
});
test("a dead app gives 502", async t => {
  const proxy = createProxy({ target: "http://127.0.0.1:1" }), base = await listen(proxy);
  t.after(() => { proxy.closeAllConnections(); proxy.close(); });
  assert.equal((await fetch(base)).status, 502);
});
test("the middleware hands the body to the app", async t => {
  const shield = createShield({ strikes: 0 });
  const app = http.createServer((req, res) => shield(req, res, err => res.end(err ? "error" : JSON.stringify([req.rawBody.toString(), req.body]))));
  const base = await listen(app);
  t.after(() => { app.closeAllConnections(); app.close(); });
  const post = body => fetch(base, { method: "POST", body });
  assert.deepEqual(await (await post(new URLSearchParams("a=1&b=2&b=3"))).json(), ["a=1&b=2&b=3", { a: "1", b: ["2", "3"] }]);
  assert.deepEqual(await (await fetch(base)).json(), ["", null]);
  assert.equal((await post("' OR 1=1 --")).status, 403);
});
test("a wrong mode is refused at start", () => assert.throws(() => createShield({ mode: "of" }), /mode must be/));
