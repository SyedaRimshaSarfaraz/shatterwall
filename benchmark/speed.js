/*
 * Speed test — how much delay does a scan add?
 *
 * Measures how long engine.analyse() takes on a mix of realistic values, so the
 * per-request overhead is a concrete number rather than a guess. A request is
 * made of several values; the per-request figure below assumes a typical count.
 *
 *   node benchmark/speed.js
 *
 * Numbers vary by machine. Run it on yours before quoting them.
 */
"use strict";
const WAF = require("../src/engine.js");

const SAMPLES = [
  "admin", "jane.doe@example.com", "wireless mouse under $20",
  "O'Brien", "report_q4_2024.pdf", "https://example.com/p?id=42&sort=price",
  "admin' OR 1=1-- ", "<script>alert(1)</script>", "../../../../etc/passwd",
  "%2527%2520OR%25201%253D1--", "{\"q\":\"shoes\",\"page\":1}",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36",
  "; cat /etc/passwd", "{{7*7}}", "' UNION SELECT username,password,id FROM users-- "
];
const VALUES_PER_REQUEST = 8; // path + a few query/body fields + a couple of headers

function timeOne(s, mode, iters) {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < iters; i++) WAF.analyse(s, mode);
  return Number(process.hrtime.bigint() - t0) / iters / 1e3; // microseconds per call
}

for (const s of SAMPLES) timeOne(s, "balanced", 2000); // warm up JIT

for (const mode of ["balanced", "strict"]) {
  const per = SAMPLES.map(s => timeOne(s, mode, 5000)).sort((a, b) => a - b);
  const mean = per.reduce((a, b) => a + b, 0) / per.length;
  const median = per[Math.floor(per.length / 2)];
  const worst = per[per.length - 1];
  const rps = Math.round(1e6 / mean);
  console.log(mode[0].toUpperCase() + mode.slice(1) + ":");
  console.log("  per value   : mean " + mean.toFixed(1) + " us, median " + median.toFixed(1) + " us, slowest " + worst.toFixed(1) + " us");
  console.log("  per request : ~" + (mean * VALUES_PER_REQUEST / 1000).toFixed(2) + " ms  (" + VALUES_PER_REQUEST + " values)");
  console.log("  throughput  : ~" + rps.toLocaleString("en-US") + " value scans/sec (single core)");
}
console.log("\nMeasured over " + SAMPLES.length + " sample values, 5,000 iterations each, after warm-up.");
