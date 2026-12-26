# Changelog

## 3.1.0

- **MIT licence** added ([LICENSE](LICENSE)).
- **Documented bypass.** A SQL injection split across two fields that gets past Balanced and Strict, with reproduction steps and the fix ([docs/bypass-split-fields.md](docs/bypass-split-fields.md)).
- **Independent payload test.** 1,359 third-party attacks replayed with no rule changes (~73% blocked): `benchmark/independent.js`, [docs/independent-test.md](docs/independent-test.md).
- **Normal-traffic test.** 64 realistic benign inputs, 0 false alarms: `benchmark/normal-traffic.js`, [docs/false-positive-test.md](docs/false-positive-test.md).
- **Speed test.** ~3 µs per value, under 0.03 ms per request: `benchmark/speed.js`, [docs/speed-test.md](docs/speed-test.md).
- Redesigned the page as a dark threat-monitor site.

## 3.0.0

- **New name.** The project is now called Shatterwall. Earlier versions were called A7 SHIELD.
- **Server.** The rules now run in a real reverse proxy and as Node middleware, with bans, monitor mode and JSON logs.
- **Detection.** 53 rules, up from 29. New families: template, NoSQL, XML, header, LDAP and object injection, request forgery, and attack tool User-Agents.
- **Independent benchmark.** Results on GoTestWAF samples, including a part that was held back while tuning.
- **Fixed code mode.** The same login with a parameterised query, to show what really stops the attack.
- **Deeper SQL.** The login now supports `UNION SELECT`, `ORDER BY`, `LIMIT` and a few functions, and shows the rows it leaks.
- **New 3D scene** in WebGL2, with a plain fallback, and a new page design.
- Fixed: `JavaScript: Basics of ...` was blocked as a script URL.

## 2.0.0

- Turned the dashboard into the "Break into this bank" challenge.

## 1.0.0

- First dashboard version.
