/*
 * A tiny SQL SELECT evaluator with MySQL-like rules.
 * It makes the bank login genuinely injectable: the input is glued into the
 * query text on purpose, then the query is parsed and run on a toy table.
 * Supports conditions, comments, UNION SELECT, ORDER BY, LIMIT and a few functions.
 * One difference from MySQL: "--" starts a comment even without a space after it,
 * as it does in PostgreSQL, SQLite and SQL Server.
 */
(function (root) {
  "use strict";
  const USERS = [
    { id: 1, username: "admin", password: "k7#Vq9!uncrackable" },
    { id: 2, username: "ali", password: "demo-pass" },
    { id: 3, username: "sara", password: "w2$Lm8!uncrackable" }
  ];

  const COLUMNS = ["id", "username", "password"];
  const FUNCTIONS = {
    concat: (...a) => a.some(v => v === null) ? null : a.join(""),
    length: v => v === null ? null : String(v).length,
    version: () => "8.0-toy", database: () => "bank", user: () => "web@localhost"
  };

  function lex(s) {
    const out = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "#" || s.startsWith("--", i)) { const n = s.indexOf("\n", i); if (n < 0) break; i = n; continue; }
      if (s.startsWith("/*", i)) { const n = s.indexOf("*/", i + 2); if (n < 0) break; i = n + 2; continue; }
      if (c === "'" || c === '"') {
        let v = "", j = i + 1;
        for (;;) {
          if (j >= s.length) throw new Error("unclosed quote");
          if (s[j] === "\\") { v += s[j + 1] || ""; j += 2; continue; }
          if (s[j] === c) { if (s[j + 1] === c) { v += c; j += 2; continue; } break; }
          v += s[j++];
        }
        out.push({ t: "val", v }); i = j + 1; continue;
      }
      let m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
      if (m) { out.push({ t: "val", v: Number(m[0]) }); i += m[0].length; continue; }
      m = /^[a-z_]\w*/i.exec(s.slice(i));
      if (m) { out.push({ t: "word", v: m[0].toLowerCase() }); i += m[0].length; continue; }
      m = /^(?:\|\||&&|<=|>=|<>|!=|[=<>+\-*\/%()!;,])/.exec(s.slice(i));
      if (!m) throw new Error("unexpected character " + c);
      out.push({ t: "op", v: m[0] }); i += m[0].length;
    }
    return out;
  }

  const num = v => typeof v === "number" ? v : parseFloat(v) || 0;
  const truthy = v => v !== null && num(v) !== 0;
  const bool = b => b ? 1 : 0;

  function compare(op, a, b) {
    if (a === null || b === null) return null;
    if (typeof a === "string" && typeof b === "string") { a = a.toLowerCase(); b = b.toLowerCase(); }
    else { a = num(a); b = num(b); }
    return bool({ "=": a === b, "!=": a !== b, "<>": a !== b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b }[op]);
  }
  function like(a, p) {
    const re = String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%+/g, "[\\s\\S]*").replace(/_/g, "[\\s\\S]");
    return bool(new RegExp("^" + re + "$", "i").test(String(a)));
  }

  /* Parses everything after WHERE and returns a function that lists the matching rows. */
  function parse(text) {
    const k = lex(text);
    let p = 0;
    const is = (...v) => k[p] && k[p].t !== "val" && v.includes(k[p].v);
    const eat = (...v) => is(...v) ? k[p++].v : null;
    const binary = (next, ops, fn) => () => {
      let left = next(), op;
      while ((op = eat(...ops))) { const l = left, r = next(), o = op; left = row => fn(o, l(row), r(row)); }
      return left;
    };
    function atom() {
      if (eat("(")) { const e = or(); if (!eat(")")) throw new Error("missing )"); return e; }
      if (eat("-")) { const e = atom(); return r => -num(e(r)); }
      if (eat("+")) return atom();
      if (eat("!")) { const e = atom(); return r => bool(!truthy(e(r))); }
      const t = k[p++];
      if (!t) throw new Error("query ended too early");
      if (t.t === "val") return () => t.v;
      if (t.v === "true" || t.v === "false") return () => bool(t.v === "true");
      if (t.v === "null") return () => null;
      if (t.t === "word" && Object.hasOwn(FUNCTIONS, t.v) && eat("(")) {
        const args = [];
        if (!eat(")")) { do args.push(or()); while (eat(",")); if (!eat(")")) throw new Error("missing )"); }
        return r => FUNCTIONS[t.v](...args.map(a => a(r)));
      }
      if (t.t === "word" && COLUMNS.includes(t.v)) return r => r[t.v];
      throw new Error("near " + t.v);
    }
    const mul = binary(atom, ["*", "/", "%"], (o, a, b) => o === "*" ? num(a) * num(b) : num(b) === 0 ? null : o === "/" ? num(a) / num(b) : num(a) % num(b));
    const add = binary(mul, ["+", "-"], (o, a, b) => a === null || b === null ? null : o === "+" ? num(a) + num(b) : num(a) - num(b));
    function cmp() {
      let left = add();
      for (;;) {
        const l = left;
        if (eat("is")) { const n = !!eat("not"); if (!eat("null")) throw new Error("near IS"); left = r => bool((l(r) === null) !== n); continue; }
        const neg = is("not") && k[p + 1] && k[p + 1].v === "like" ? !!eat("not") : false;
        if (eat("like")) { const r2 = add(); left = r => bool(!!like(l(r), r2(r)) !== neg); continue; }
        const op = eat("=", "!=", "<>", "<", ">", "<=", ">=");
        if (!op) return left;
        const r2 = add();
        left = r => compare(op, l(r), r2(r));
      }
    }
    function not() { if (eat("not")) { const e = not(); return r => bool(!truthy(e(r))); } return cmp(); }
    const and = binary(not, ["and", "&&"], (o, a, b) => bool(truthy(a) && truthy(b)));
    const xor = binary(and, ["xor"], (o, a, b) => bool(truthy(a) !== truthy(b)));
    const or = binary(xor, ["or", "||"], (o, a, b) => bool(truthy(a) || truthy(b)));
    const need = w => { if (!eat(w)) throw new Error(k[p] ? "near " + k[p].v : "query ended too early"); };
    const whole = () => { const t = k[p++]; if (!t || typeof t.v !== "number") throw new Error("expected a number"); return t.v; };

    const where = or(), extra = [];
    while (eat("union")) {
      const all = !!eat("all");
      if (!all) eat("distinct");
      need("select");
      const cells = [];
      do {
        if (eat("*")) COLUMNS.forEach(c => cells.push(r => { if (!r) throw new Error("no table used"); return r[c]; }));
        else { const e = or(); cells.push(r => e(r || {})); }
      } while (eat(","));
      let table = [null], cond = null;
      if (eat("from")) {
        const t = k[p++];
        if (!t || t.v !== "users") throw new Error("table '" + (t ? t.v : "") + "' doesn't exist");
        table = USERS;
        if (eat("where")) cond = or();
      }
      if (cells.length !== COLUMNS.length) throw new Error("the SELECT statements have a different number of columns");
      extra.push({ all, cells, table, cond });
    }
    let order = 0, down = false, skip = 0, limit = Infinity;
    if (eat("order")) {
      need("by");
      if (k[p] && COLUMNS.includes(k[p].v)) order = COLUMNS.indexOf(k[p++].v) + 1; else order = whole();
      if (order < 1 || order > COLUMNS.length) throw new Error("unknown column '" + order + "' in ORDER BY");
      down = eat("asc", "desc") === "desc";
    }
    if (eat("limit")) { limit = whole(); if (eat(",")) { skip = limit; limit = whole(); } else if (eat("offset")) skip = whole(); }
    if (p < k.length) throw new Error("near " + k[p].v);

    return () => {
      let rows = USERS.filter(u => truthy(where(u))).map(u => COLUMNS.map(c => u[c]));
      extra.forEach(e => {
        rows = rows.concat(e.table.filter(r => !e.cond || truthy(e.cond(r))).map(r => e.cells.map(c => c(r))));
        if (!e.all) rows = [...new Map(rows.map(r => [JSON.stringify(r), r])).values()];
      });
      if (order) rows.sort((a, b) => (a[order - 1] > b[order - 1] ? 1 : a[order - 1] < b[order - 1] ? -1 : 0) * (down ? -1 : 1));
      return rows.slice(skip, skip + limit);
    };
  }

  /* The mistake: user input becomes part of the query text. */
  function login(username, password) {
    const where = "username='" + username + "' AND password='" + password + "'";
    const honest = USERS.some(u => u.username === username && u.password === password);
    try {
      const rows = parse(where)(), first = rows[0];
      return { ok: !!first, user: first ? String(first[1]) : null, injected: !!first && !honest, error: null, rows };
    } catch (e) {
      return { ok: false, user: null, injected: false, error: e.message, rows: [] };
    }
  }

  /* The fix: the query never changes and the input is only ever compared as a value. */
  function loginSafe(username, password) {
    const u = USERS.find(r => r.username === username && r.password === password);
    return { ok: !!u, user: u ? u.username : null, injected: false, error: null, rows: u ? [COLUMNS.map(c => u[c])] : [] };
  }

  const api = { login, loginSafe, COLUMNS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ShatterwallSQL = api;
})(typeof window !== "undefined" ? window : this);
