/* Starts the practice bank twice: once bare, once behind the shield. Run with: npm run demo */
"use strict";
const { createBank } = require("./vulnerable-bank.js");
const { createProxy } = require("../server/waf.js");

const BANK = Number(process.env.BANK_PORT || 4000), SHIELD = Number(process.env.SHIELD_PORT || 8080);
const stop = e => { console.error("Error: " + e.message); process.exit(1); };

createBank().on("error", stop).listen(BANK, "127.0.0.1", () => {
  createProxy({
    target: "http://127.0.0.1:" + BANK,
    onEvent: e => console.log(e.action.toUpperCase().padEnd(9), e.method.padEnd(4), e.path.padEnd(12), "score", String(e.score ?? "-").padEnd(3), (e.rules || []).join(" "), e.banned ? "address banned" : "")
  }).on("error", stop).listen(SHIELD, "127.0.0.1", () => console.log(`
Unprotected bank   http://127.0.0.1:${BANK}
Behind Shatterwall   http://127.0.0.1:${SHIELD}

Log in to each one as  admin'--  with any password. Press Ctrl+C to stop.
`));
});
