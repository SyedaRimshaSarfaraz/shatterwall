/*
 * A deliberately vulnerable web app to practise on. Never put it on a public server.
 * It listens on 127.0.0.1 only, and its "files" are strings in memory, so the
 * worst an attack can reach is made-up data.
 */
"use strict";
const http = require("node:http");
const path = require("node:path");
const SQL = require("../src/sql.js");

const FILES = {
  "/srv/bank/statements/march.txt": "March: balance 1,240.00",
  "/srv/bank/statements/april.txt": "April: balance 1,310.50",
  "/etc/passwd": "root:x:0:0:made-up file:/root:/bin/sh"
};
const page = body => `<!doctype html><meta charset="utf-8"><title>Practice bank</title>${body}`;

function createBank() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, "http://bank.local");
    const send = (status, body) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8" }); res.end(page(body)); };

    if (url.pathname === "/login" && req.method === "POST") {
      let raw = "";
      req.on("data", c => { raw += c; if (raw.length > 1e6) req.destroy(); });
      req.on("end", () => {
        const form = new URLSearchParams(raw);
        const r = SQL.login(form.get("username") || "", form.get("password") || ""); // SQL injection
        if (r.error) return send(500, "Database error: " + r.error);
        send(r.ok ? 200 : 401, r.ok ? "Welcome, " + r.user : "Wrong username or password");
      });
    } else if (url.pathname === "/search") {
      send(200, "Results for " + (url.searchParams.get("q") || "")); // Cross-site scripting
    } else if (url.pathname === "/statement") {
      const file = FILES[path.posix.join("/srv/bank/statements", url.searchParams.get("file") || "")]; // Path traversal
      send(file ? 200 : 404, file || "No such statement");
    } else {
      send(200, `<h1>Practice bank</h1>
<form method="post" action="/login"><input name="username" placeholder="Username"> <input name="password" placeholder="Password"> <button>Log in</button></form>
<form action="/search"><input name="q" placeholder="Search"> <button>Search</button></form>
<p><a href="/statement?file=march.txt">March statement</a>`);
    }
  });
}

module.exports = { createBank };
