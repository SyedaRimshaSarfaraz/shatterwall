/*
 * Normal-traffic test — does Shatterwall let real users through?
 *
 * A firewall that blocks attacks is only half the job; it also has to leave
 * ordinary traffic alone. This runs a set of realistic benign inputs — the kind
 * of thing people type while browsing and shopping — through the engine and
 * reports how often it blocks them by mistake (the false-alarm rate).
 *
 * None of these are attacks. Several are deliberately awkward: names with
 * apostrophes, search queries that mention SQL or script, maths, file names,
 * URLs and JSON. A good firewall should pass all of them.
 *
 *   node benchmark/normal-traffic.js
 */
"use strict";
const WAF = require("../src/engine.js");

// { value, where? } — realistic values from real request parts
const TRAFFIC = [
  // Names (apostrophes and accents are normal)
  "O'Brien", "D'Angelo", "Keisha O'Neill", "Renée Dubois", "Müller", "José",
  // Search queries, including ones that mention attack words harmlessly
  "cheap flights to Lahore", "best SQL tutorial for beginners", "how to write a script for a play",
  "union jack t-shirt", "order by phone", "noir film about a bank heist", "1080p monitor under $200",
  "C++ vs Rust performance", "select the right running shoes", "drop-shoulder sweater",
  "where is my order", "comment allez-vous", "men's shoes size 10", "x & y coordinates explained",
  // Product titles and descriptions
  "Samsung 55\" 4K Smart TV", "LEGO Star Wars 75192", "100% cotton, pre-shrunk",
  "Shampoo & conditioner set", "Fits models A1 < A5", "Save 20% today only",
  "Herbal tea (caffeine-free)", "2-in-1 laptop, 16GB RAM", "USB-C to USB-A cable, 2m",
  // Reviews and feedback (free text)
  "Great service, thank you!", "Arrived 2 days early :) 5/5", "It broke after a week -- disappointed.",
  "Does it work with macOS 14? I'm on an M3.", "Price went from $40 to $30, nice.",
  "The instructions say step 1 && step 2, confusing.", "Love it <3", "Would buy again!!!",
  // Addresses, codes, references
  "Flat 3/2, 10 Mall Road", "Apt #4B", "Order #A1023-77", "Invoice 2024/0098",
  "GB29 NWBK 6016 1331 9268 19", "+92 300 1234567", "lat 31.52, lng 74.35",
  // File names and paths users legitimately type
  "report_q4_2024.pdf", "family-photo (1).jpg", "notes.final.v2.docx", "budget 2025.xlsx",
  // Emails and URLs
  "jane.doe@example.com", "see https://example.com/products?id=42&sort=price",
  "https://maps.example.com/?q=coffee+near+me", "visit www.example.org/help#faq",
  // Prices, maths, measurements
  "2 + 2 = 4", "is 3 > 2?", "discount: 15% off", "£19.99", "5 x 7 photo print", "a=b is not a=c",
  // JSON and form bodies an app sends
  { value: '{"name":"Ali","qty":2,"notes":"ring the bell"}', where: undefined },
  { value: '{"query":"wireless mouse","page":1}', where: undefined },
  { value: "firstName=Mary-Jane&lastName=O'Connor&city=Karachi", where: undefined },
  // Cookies and headers (benign)
  { value: "session=8f3b2a; theme=dark; lang=en-GB", where: undefined },
  { value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36", where: "user-agent" },
  { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Safari/604.1", where: "user-agent" }
].map(x => typeof x === "string" ? { value: x, where: undefined } : x);

for (const mode of ["balanced", "strict"]) {
  let wrong = 0; const flagged = [];
  for (const t of TRAFFIC) {
    const r = WAF.analyse(t.value, mode, t.where);
    if (r.blocked) { wrong++; flagged.push({ value: t.value, score: r.score, rules: r.hits.map(h => h.id) }); }
  }
  const rate = (100 * wrong / TRAFFIC.length).toFixed(1);
  console.log(mode[0].toUpperCase() + mode.slice(1) + ": " + (TRAFFIC.length - wrong) + "/" + TRAFFIC.length +
    " passed, " + wrong + " false alarm" + (wrong === 1 ? "" : "s") + " (" + rate + "%)");
  flagged.forEach(f => console.log("   false alarm:", JSON.stringify(f.value).slice(0, 80), "->", f.rules.join(",")));
}
console.log("\n" + TRAFFIC.length + " realistic benign inputs across names, searches, reviews, files, URLs, JSON, cookies and user-agents.");
