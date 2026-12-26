/* Prints the accuracy table. Run with: npm run benchmark */
"use strict";
const Shatterwall = require("../src/engine.js");
const own = require("../src/corpus.js");
const outside = require("./gotestwaf.js");

const sets = [["Project samples", own], ["GoTestWAF, held back", outside.filter(s => !s.tuned)], ["GoTestWAF, used for tuning", outside.filter(s => s.tuned)]];
const share = (n, of) => (n + "/" + of).padStart(7) + (" (" + Math.round(n / of * 100) + "%)").padStart(7);

for (const mode of Object.keys(Shatterwall.THRESHOLDS)) {
  console.log("\n" + mode[0].toUpperCase() + mode.slice(1) + " mode".padEnd(20) + "attacks caught    harmless text blocked");
  for (const [name, set] of sets) {
    const r = Shatterwall.benchmark(set, mode);
    console.log("  " + name.padEnd(27) + share(r.caught, r.attacks) + "    " + share(r.falseAlarms, r.benign));
  }
}

const text = "user=ali&note=Please send the March statement to my new address. ".repeat(4);
const start = process.hrtime.bigint(), runs = 5000;
for (let i = 0; i < runs; i++) Shatterwall.analyse(text);
console.log("\nSpeed: " + (Number(process.hrtime.bigint() - start) / 1e3 / runs).toFixed(0) + " microseconds to check " + text.length + " characters");
