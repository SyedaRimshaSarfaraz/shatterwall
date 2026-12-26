"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SQL = require("../src/sql.js");
const Shatterwall = require("../src/engine.js");

test("the right password logs in and is not an injection", () => {
  const r = SQL.login("ali", "demo-pass");
  assert.equal(r.user, "ali");
  assert.equal(r.injected, false);
});
test("a wrong password fails", () => assert.equal(SQL.login("admin", "guess").ok, false));
test("a stray quote is a database error", () => assert.ok(SQL.login("O'Brien", "x").error));

const TRICKS = [["admin'--", "x"], ["admin' OR '1'='1' --", "x"], ["' || 1=1 -- x", "x"], ["' OR 'a' LIKE 'a' -- ", "x"], ["' OR true OR '", "x"], ["'='", "'='"], ["'-0-'", "'-0-'"], ["' UNION SELECT 1,'admin','x' -- ", "x"]];
for (const [u, p] of TRICKS) {
  test("login is injectable with " + u, () => { const r = SQL.login(u, p); assert.ok(r.injected && r.user === "admin", JSON.stringify(r)); });
  test("the parameterised login resists " + u, () => assert.equal(SQL.loginSafe(u, p).ok, false));
}
test("the parameterised login still accepts a real user", () => assert.equal(SQL.loginSafe("ali", "demo-pass").user, "ali"));

test("UNION SELECT reads the whole table", () => assert.equal(SQL.login("' UNION SELECT * FROM users -- ", "x").rows.length, 3));
test("UNION needs the right number of columns", () => assert.match(SQL.login("' UNION SELECT 1,2 -- ", "x").error, /number of columns/));
test("ORDER BY reveals the number of columns", () => {
  assert.equal(SQL.login("' ORDER BY 3 -- ", "x").error, null);
  assert.match(SQL.login("' ORDER BY 4 -- ", "x").error, /unknown column/);
});
test("functions and LIMIT work", () => assert.deepEqual(SQL.login("' UNION SELECT 1,concat(username,':',id),version() FROM users LIMIT 1 -- ", "x").rows, [[1, "admin:1", "8.0-toy"]]));
test("object property names are not functions or columns", () => ["constructor", "toString()", "__proto__"].forEach(x => assert.ok(SQL.login("' OR " + x + " -- ", "x").error, x)));

test("each shield setting can be beaten", () => ["balanced", "strict"].forEach(m => {
  ["' OR true OR '", "'-0-'"].forEach(t => assert.equal(Shatterwall.analyse(t, m).blocked, false));
}));
