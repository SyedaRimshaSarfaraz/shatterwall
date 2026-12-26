/*
 * Independent payload replay — a fairer score than Shatterwall's own benchmark.
 *
 * It runs a large set of attack payloads written by other people (the
 * PayloadsAllTheThings project) through the SAME detection engine, with NO
 * rule changes, and reports how many are blocked. These payloads were never
 * used to tune Shatterwall, so the result is not flattering by construction.
 *
 * This is a payload replay, not a live-proxy test: each line is scored on its
 * own, the way a single request value would be. Blank lines and comment lines
 * are dropped and payloads de-duplicated.
 *
 * Usage:
 *   node benchmark/independent.js [payload-dir]
 * The directory holds .txt files whose names start with a category prefix
 * (sqli_, xss_, cmd_, traversal_, nosql_). See docs/independent-test.md for the
 * exact files and the commands to fetch them.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const WAF = require("../src/engine.js");

const PREFIX = { sqli: "SQL Injection", xss: "Cross-Site Scripting", cmd: "Command Injection", traversal: "Path Traversal", nosql: "NoSQL Injection" };
const dir = process.argv[2] || path.join(__dirname, "independent-payloads");

if (!fs.existsSync(dir)) {
  console.error("No payload directory at " + dir + "\nSee docs/independent-test.md for how to fetch the payload files.");
  process.exit(1);
}

const clean = f => fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)
  .map(s => s.trim())
  .filter(s => s && !s.startsWith("#") && !s.startsWith("//") && !/^[-=]{3,}$/.test(s));

const buckets = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".txt"))) {
  const cat = PREFIX[f.split("_")[0]];
  if (!cat) continue;
  (buckets[cat] = buckets[cat] || []).push(...clean(f));
}

let TN = 0, CB = 0, CS = 0;
const rows = [], misses = {};
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "-";
for (const [cat, list] of Object.entries(buckets)) {
  const set = [...new Set(list)];
  let cb = 0, cs = 0; const miss = [];
  for (const p of set) {
    if (WAF.analyse(p, "balanced").blocked) cb++; else if (miss.length < 6) miss.push(p);
    if (WAF.analyse(p, "strict").blocked) cs++;
  }
  rows.push({ category: cat, payloads: set.length, balancedBlocked: cb, strictBlocked: cs });
  misses[cat] = miss; TN += set.length; CB += cb; CS += cs;
}

console.log("Category".padEnd(24), "N".padStart(5), "Balanced".padStart(16), "Strict".padStart(16));
for (const r of rows) console.log(r.category.padEnd(24), String(r.payloads).padStart(5),
  (r.balancedBlocked + " " + pct(r.balancedBlocked, r.payloads)).padStart(16),
  (r.strictBlocked + " " + pct(r.strictBlocked, r.payloads)).padStart(16));
console.log("-".repeat(64));
console.log("TOTAL".padEnd(24), String(TN).padStart(5), (CB + " " + pct(CB, TN)).padStart(16), (CS + " " + pct(CS, TN)).padStart(16));

const out = {
  source: "swisskyrepo/PayloadsAllTheThings",
  method: "Payload replay through src/engine.js with NO rule changes; blank/comment lines dropped, payloads de-duplicated; each payload scored on its own.",
  generated: new Date().toISOString(),
  total: { payloads: TN, balancedBlocked: CB, strictBlocked: CS },
  categories: rows,
  exampleMisses: misses
};
fs.writeFileSync(path.join(__dirname, "independent-results.json"), JSON.stringify(out, null, 2) + "\n");
console.log("\nWrote benchmark/independent-results.json");
