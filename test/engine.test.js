"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Shatterwall = require("../src/engine.js");
const CORPUS = require("../src/corpus.js");

for (const s of CORPUS) {
  const shouldBlock = s.known ? !s.attack : s.attack;
  test((s.attack ? "attack" : "benign") + (s.known ? " (known limit)" : "") + ": " + JSON.stringify(s.text), () => {
    const r = Shatterwall.analyse(s.text, "balanced");
    assert.equal(r.blocked, shouldBlock, "score=" + r.score + " rules=" + r.hits.map(h => h.id));
  });
}

test("rule IDs are unique", () => assert.equal(new Set(Shatterwall.RULES.map(r => r.id)).size, Shatterwall.RULES.length));
test("every rule has points and a reason", () => Shatterwall.RULES.forEach(r => assert.ok(r.points > 0 && r.why && r.cat && r.re, r.id)));
test("decodes double URL encoding", () => assert.equal(Shatterwall.normalise("%2527").text, "'"));
test("decodes overlong UTF-8", () => assert.equal(Shatterwall.normalise("%C0%AE%C0%AE%C0%AF").text, "../"));
test("a broken % sequence does not stop decoding", () => assert.ok(Shatterwall.normalise("%zz%ff%27").text.endsWith("'")));
test("an invalid entity does not crash", () => assert.doesNotThrow(() => Shatterwall.analyse("&#99999999;&#xffffffff;")));
test("empty input is clean", () => assert.equal(Shatterwall.analyse("").score, 0));
test("oversized input is blocked", () => assert.ok(Shatterwall.analyse("a".repeat(5000)).blocked));
test("attack tool names only count in a User-Agent", () => {
  assert.equal(Shatterwall.analyse("sqlmap/1.7").blocked, false);
  assert.equal(Shatterwall.analyse("sqlmap/1.7", "balanced", "user-agent").blocked, true);
});
test("strict blocks everything balanced blocks", () => CORPUS.forEach(s => {
  if (Shatterwall.analyse(s.text, "balanced").blocked) assert.ok(Shatterwall.analyse(s.text, "strict").blocked, s.text);
}));

// A slow regular expression would let one request freeze the server (ReDoS).
for (const part of ["<", "'", "../", "' or ", "<a ", "%25", "/*", "; ", " ", "\"on", "&#39;", "((", "${IFS}", "$", "{{", "<!doctype ", "do {", "<!entity", "( & ", ":1.1", "O:1:\"", "*)(", "\\u0027", "\n", "//a", "' ) ", "on error "]) {
  test("hostile repeat of " + JSON.stringify(part) + " stays fast", () => {
    Shatterwall.analyse("warm up");
    const start = process.hrtime.bigint();
    Shatterwall.analyse(part.repeat(Math.floor(Shatterwall.MAX_LENGTH / part.length)));
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    assert.ok(ms < 250, "took " + ms.toFixed(0) + " ms");
  });
}

test("a null byte anywhere is treated as evasion", () => {
  assert.ok(Shatterwall.analyse("package.json.bak%00.md").blocked);
  assert.ok(Shatterwall.analyse("/etc/passwd\u0000.png").blocked);
  assert.equal(Shatterwall.analyse("report.final.bak.md").blocked, false);
});
test("a zero-width character hidden inside a word is evasion", () => {
  assert.ok(Shatterwall.analyse("java\u200bscript:alert(1)".replace("java","<a href=java")).blocked);
  assert.equal(Shatterwall.analyse("a normal sentence").blocked, false);
});
