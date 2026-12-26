/* Keeps the page and the README in step with the code. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Shatterwall = require("../src/engine.js");
const own = require("../src/corpus.js");
const outside = require("../benchmark/gotestwaf.js");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("every file the page and the documents point to exists", () => {
  const links = [...read("index.html").matchAll(/(?:src|href)="([^"#:]+)"/g)].map(m => m[1]);
  for (const doc of ["README.md", "CONTRIBUTING.md"]) links.push(...[...read(doc).replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)#:]+)\)/g)].map(m => m[1]));
  assert.ok(links.length > 6);
  links.forEach(f => assert.ok(fs.existsSync(path.join(root, f)), f));
});
test("the README shows the current benchmark results", () => {
  const readme = read("README.md");
  const cell = (set, mode) => { const r = Shatterwall.benchmark(set, mode); return r.caught + " of " + r.attacks + " | " + r.falseAlarms + " of " + r.benign; };
  for (const [name, set] of [["GoTestWAF, held back", outside.filter(s => !s.tuned)], ["GoTestWAF, used for tuning", outside.filter(s => s.tuned)], ["Project samples", own]]) {
    for (const mode of ["balanced", "strict"]) assert.ok(readme.includes("| " + name + " | " + mode[0].toUpperCase() + mode.slice(1) + " | " + cell(set, mode) + " |"), name + " " + mode + ": " + cell(set, mode));
  }
  assert.ok(readme.includes(Shatterwall.RULES.length + " rules"));
});
test("every kind of attack has its fix explained on the page", () => {
  const app = read("site/app.js");
  new Set(Shatterwall.RULES.map(r => r.cat)).forEach(c => { if (c !== "Attack Tool") assert.ok(app.includes('"' + c + '": ['), c); });
});
