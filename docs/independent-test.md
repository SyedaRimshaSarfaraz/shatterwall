# A fairer score: independent payloads, no rule changes

Shatterwall's own benchmark, and even the Juice Shop test, use attacks chosen close to the rules. A fairer question is: how does the engine do against a large set of attacks written by **other people**, that were never used to tune it, with **no rule changes first**?

This test answers that. It replays attack payloads from [PayloadsAllTheThings](https://github.com/swisskyrepo/PayloadsAllTheThings) — a widely used, third-party collection — through the same `src/engine.js`, unchanged.

## Method and honesty

This is a **payload replay, not a live-proxy test**. Each payload is scored on its own, the way a single request value would be, and counted as blocked if it reaches the threshold. Blank lines and comment lines are dropped and payloads de-duplicated. A live DVWA run (the usual "second site") was not possible in this environment because it needs a MySQL database that was not available; the held-out payload replay is the fair alternative, and it is if anything harsher, because the files include fuzzing fragments and polyglot pieces that are not working attacks on their own.

## Result (no rule changes)

| Category | Payloads | Balanced blocked | Strict blocked |
|---|---|---|---|
| Cross-Site Scripting | 126 | 125 (99.2%) | 125 (99.2%) |
| Path Traversal | 140 | 126 (90.0%) | 130 (92.9%) |
| SQL Injection | 624 | 507 (81.3%) | 508 (81.4%) |
| NoSQL Injection | 26 | 21 (80.8%) | 21 (80.8%) |
| Command Injection | 443 | 218 (49.2%) | 228 (51.5%) |
| **Total** | **1,359** | **997 (73.4%)** | **1,012 (74.5%)** |

So about **three in four** independent payloads are caught with no tuning at all. That is a believable number for a small rule set, and more useful than a near-perfect score on a tuned test.

## What the misses show

Most command-injection "misses" are bare metacharacters on their own — `|`, `;`, `` ` ``, `||` — which are fuzzing primitives, not commands, and blocking them would wreck normal text. That one category drags the total down. The real, fixable gaps the test surfaced are more specific:

- **`winnt/system32` is not matched** (only `windows/system32` is), so `../winnt/system32/cmd.exe` slips through on a single `../`.
- **`.htaccess` is not in the sensitive-file list** (`.env`, `wp-config.php`, `.git/config` and others are).
- An XSS attribute payload that puts a literal `>` **inside** a quoted value (`<x 1=">" onxxx=1`) ends the tag early for the regex and dodges the event-handler rule.

These are good next rules to add — and, unlike tuning to a test, they came from attacks the engine had never seen.

## Reproduce it

```
# From the Shatterwall folder, fetch the payload files (any recent commit):
mkdir -p benchmark/independent-payloads && cd benchmark/independent-payloads
base="https://raw.githubusercontent.com/swisskyrepo/PayloadsAllTheThings/master"
curl -sSL "$base/SQL%20Injection/Intruder/Auth_Bypass.txt"        -o sqli_authbypass.txt
curl -sSL "$base/SQL%20Injection/Intruder/Auth_Bypass2.txt"       -o sqli_bypass2.txt
curl -sSL "$base/SQL%20Injection/Intruder/Generic_UnionSelect.txt" -o sqli_union.txt
curl -sSL "$base/SQL%20Injection/Intruder/Generic_Fuzz.txt"       -o sqli_fuzz.txt
curl -sSL "$base/XSS%20Injection/Intruders/BRUTELOGIC-XSS-STRINGS.txt" -o xss_burp.txt
curl -sSL "$base/XSS%20Injection/Intruders/XSS_Polyglots.txt"     -o xss_polyglots.txt
curl -sSL "$base/Command%20Injection/Intruder/command_exec.txt"   -o cmd_exec.txt
curl -sSL "$base/Directory%20Traversal/Intruder/directory_traversal.txt" -o traversal_patt.txt
curl -sSL "$base/NoSQL%20Injection/Intruder/NoSQL.txt"            -o nosql_patt.txt
cd ../..

# Run the replay (prints the table, writes benchmark/independent-results.json):
node benchmark/independent.js
```

Exact counts depend on the snapshot of the payload files you fetch. The numbers above, and the saved [`benchmark/independent-results.json`](../benchmark/independent-results.json), are from a run on 2026-12-26.
