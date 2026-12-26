/* Results of benchmark/juice-shop.js, for the evidence table on the page. Regenerate with that script. */
(function (root) {
  "use strict";
  const RESULTS = [
 {
  "attack": "Login bypass (sign in as an admin)",
  "category": "SQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 12,
  "rules": [
   "SQL-101",
   "SQL-102",
   "SQL-106"
  ]
 },
 {
  "attack": "Log in as a named user",
  "category": "SQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 7,
  "rules": [
   "SQL-105",
   "SQL-106"
  ]
 },
 {
  "attack": "Steal every user's credentials (UNION)",
  "category": "SQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 7,
  "rules": [
   "SQL-104",
   "SQL-106"
  ]
 },
 {
  "attack": "Dump the database schema (UNION)",
  "category": "SQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 10,
  "rules": [
   "SQL-104",
   "SQL-106",
   "SQL-109"
  ]
 },
 {
  "attack": "Update every product review at once",
  "category": "NoSQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 5,
  "rules": [
   "NOS-601"
  ]
 },
 {
  "attack": "Make the server sleep",
  "category": "NoSQL Injection",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 5,
  "rules": [
   "SQL-108"
  ]
 },
 {
  "attack": "Reflected XSS",
  "category": "Cross-Site Scripting",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 16,
  "rules": [
   "XSS-204",
   "XSS-205",
   "XSS-206",
   "XSS-208"
  ]
 },
 {
  "attack": "Read a sensitive backup (poison null byte)",
  "category": "Path Traversal",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 5,
  "rules": [
   "EVA-001"
  ]
 },
 {
  "attack": "Climb out of the web root",
  "category": "Path Traversal",
  "worksOnBareApp": false,
  "bareStatus": 403,
  "wafBlocks": true,
  "score": 13,
  "rules": [
   "PATH-301",
   "PATH-302",
   "PATH-303"
  ]
 },
 {
  "attack": "Open redirect (allowlist bypass)",
  "category": "Request Forgery",
  "worksOnBareApp": true,
  "bareStatus": 302,
  "wafBlocks": false,
  "score": 0,
  "rules": []
 },
 {
  "attack": "Scanner traffic (sqlmap User-Agent)",
  "category": "Attack Tool",
  "worksOnBareApp": true,
  "bareStatus": 200,
  "wafBlocks": true,
  "score": 5,
  "rules": [
   "BOT-981"
  ]
 }
];
  if (typeof module !== "undefined" && module.exports) module.exports = RESULTS;
  else root.SHATTERWALL_JUICE = RESULTS;
})(typeof window !== "undefined" ? window : this);
