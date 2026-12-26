# Shatterwall

A web application firewall you can read. It scores each request against 53 rules, blocks attacks and explains every decision.

**[Try the live demo](https://syedarimshasarfaraz.github.io/shatterwall/)**

![The shield blocks admin'-- and then misses ' OR true OR '](docs/media/preview.gif)

> **For education only.** Shatterwall is not a production firewall. For a live site, use ModSecurity or Coraza with the OWASP Core Rule Set.

## Try it

**In the browser:** open `index.html`. There is nothing to install, and nothing you type leaves the page.

**On a server**, with Node.js 20 or newer:

```
npm run demo
```

This starts a practice bank twice. Send both the same attack:

```
$ curl -d "username=admin'--" 127.0.0.1:4000/login      # no shield
Welcome, admin

$ curl -d "username=admin'--" 127.0.0.1:8080/login      # behind the shield
{"error":"Request blocked by Shatterwall","request":"..."}
```

## The challenge

Get in as `admin` without the password. There are four settings:

| Setting | What you face |
|---|---|
| No shield | Your input is glued into a SQL query. Learn the basic attack here. |
| Balanced | The firewall blocks at 5 points |
| Strict | It blocks at 3 points |
| Fixed code | No firewall, but the login uses a parameterised query |

The first three can all be beaten. The fourth cannot, and that is the lesson: **a WAF is an extra layer, and the real fix belongs in the code.**

## Accuracy

`npm run benchmark` prints this table, and a test checks that it is up to date.

| Samples | Mode | Attacks blocked | Harmless texts blocked |
|---|---|---|---|
| GoTestWAF, held back | Balanced | 48 of 57 | 0 of 24 |
| GoTestWAF, held back | Strict | 50 of 57 | 0 of 24 |
| GoTestWAF, used for tuning | Balanced | 69 of 69 | 0 of 23 |
| GoTestWAF, used for tuning | Strict | 69 of 69 | 1 of 23 |
| Project samples | Balanced | 62 of 72 | 3 of 54 |
| Project samples | Strict | 64 of 72 | 5 of 54 |

- **GoTestWAF** is a public tool for testing firewalls, written by Wallarm. Its payload texts are run through the engine here. The tool itself is not used.
- **Held back** is the row to trust most. The rules were tuned on the other part, and these samples were used for scoring only. It is still a small set, and a few of its texts were seen while the benchmark was being set up.
- **Before the tuning**, version 2 blocked 31 of the 57 held-back attacks.
- **Project samples** were written together with the rules, so they show that nothing broke. They do not measure real-world accuracy.

## Use it with your own app

As a reverse proxy in front of any HTTP app:

```
node server/cli.js proxy --target http://localhost:3000 --mode balanced
```

As middleware, installed before any body parser:

```js
const { createShield } = require("./server/waf.js");

app.use(createShield({ mode: "balanced", onEvent: e => console.log(JSON.stringify(e)) }));
```

Or check one text:

```
$ node server/cli.js scan "%2527%2520OR%25201%253D1--"
BLOCKED  score 12, limit 5
decoded  ' OR 1=1--
  +5  SQL-101  Quote followed by an always-true comparison
  +5  SQL-102  Numeric tautology such as OR 1=1
  +2  SQL-106  Input ends with a SQL comment marker
```

Start with `--monitor`. It logs what would be blocked and lets everything through, so you can find false alarms first. All options are listed by `node server/cli.js --help` and at the top of [server/waf.js](server/waf.js).

## How detection works

1. **Decode** up to five layers of encoding. `%2527` becomes `'`.
2. **Prepare** a cleaned copy of the input for each attack family.
3. **Score** it. There are 53 rules, and each match adds 2, 3 or 5 points.
4. **Decide** by comparing the score with the limit.

The scoring idea comes from the OWASP Core Rule Set. The rules here are much simpler and are not copied from it. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) covers the design, its trade-offs and what an attacker can still do.

## Tested against a real app

Shatterwall was run in front of [OWASP Juice Shop](https://github.com/juice-shop/juice-shop), a deliberately vulnerable practice app. Of ten attacks that work against the bare app, Shatterwall blocks nine; it misses an open redirect, for the reason explained in the write-up. The test is reproducible with `node benchmark/juice-shop.js`. See [docs/juice-shop-test.md](docs/juice-shop-test.md).

## Known bypasses (spoilers)

| Input | Why Balanced misses it |
|---|---|
| `'='` | Valid SQL with no keyword to match |
| `'-0-'` | Uses arithmetic instead of OR or AND |
| `' OR true OR '` | No comparison and no comment |
| `'-top['al'+'ert'](1)-'` | The function name is built from pieces |
| `../config` | One `../` is common in normal text. Strict catches it. |
| `http://localhost/admin` | Developers write this all the time. Strict catches it. |
| `bill; /???/??t notes` | Shell wildcards hide the command name |

The full list is in `src/corpus.js`, marked `known`. Balanced also blocks some harmless text, such as "The parliament's union select committee met today".

A worked-through bypass, with steps you can repeat, is in [docs/bypass-split-fields.md](docs/bypass-split-fields.md): a SQL injection split across two fields so that neither half looks dangerous on its own. It gets past Balanced and Strict, because the engine scores each value separately and never sees the query the app builds. The dependable fix is a parameterised query in the application.

## More testing

Three further tests, each reproducible:

- **Independent payloads, no rule changes.** 1,359 attacks from the third-party [PayloadsAllTheThings](https://github.com/swisskyrepo/PayloadsAllTheThings) set, replayed through the engine untouched: about 73% blocked. A fairer score than a tuned benchmark. `node benchmark/independent.js` — see [docs/independent-test.md](docs/independent-test.md).
- **Normal traffic.** 64 realistic benign inputs (names with apostrophes, searches, reviews, files, URLs): 0 false alarms in both modes. `node benchmark/normal-traffic.js` — see [docs/false-positive-test.md](docs/false-positive-test.md).
- **Speed.** About 3 µs per value, under 0.03 ms per request. `node benchmark/speed.js` — see [docs/speed-test.md](docs/speed-test.md).

## What is real and what is simulated

| Real | Simulated |
|---|---|
| The injectable login, a small SQL evaluator with a toy table | The background traffic and its IP addresses |
| The decoding, rules and scores | The damage from search and feedback attacks on the page |
| The test results shown on the page | |
| The server, its blocking and its bans | |

## Project layout

| Path | Purpose |
|---|---|
| `src/` | Detection engine, SQL evaluator and the project samples |
| `site/`, `index.html` | The challenge |
| `server/` | Proxy, middleware and command line |
| `examples/` | The practice bank and the demo |
| `benchmark/` | GoTestWAF samples and the accuracy table |
| `test/` | Automated tests, run with `npm test` |

The project has no dependencies and no build step. The 3D scene is plain WebGL2. See [CONTRIBUTING.md](CONTRIBUTING.md) to add a rule and [SECURITY.md](SECURITY.md) to report a problem.

## Licence

MIT — see [LICENSE](LICENSE). You are free to use, change and share the code; keep the copyright line.

## Credits

Created by Syeda Rimsha Sarfaraz. Built with AI assistance.

Fonts: Archivo and JetBrains Mono. Test samples: GoTestWAF. Independent payloads: PayloadsAllTheThings. Licences are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
