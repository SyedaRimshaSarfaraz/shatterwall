# Speed test: how much delay does it add?

Any engineer looking at a firewall asks what it costs per request. This measures how long `engine.analyse()` takes on a mix of realistic values, so the overhead is a concrete number.

## Method

Fifteen sample values (benign and malicious) are scanned 5,000 times each after a warm-up, timed with `process.hrtime`. A real request is several values (path, a few query or body fields, a couple of headers), so the per-request figure assumes eight values.

## Result

Measured on the project's build machine (single core, Node 22):

| Mode | Per value (mean) | Per request (~8 values) | Throughput |
|---|---|---|---|
| Balanced | ~3.1 µs | ~0.02 ms | ~320,000 value scans/sec |
| Strict | ~4.1 µs | ~0.03 ms | ~250,000 value scans/sec |

The scan adds well under a tenth of a millisecond to a request — far below the network and application time of any real site, so it is not a bottleneck. Numbers vary by machine; run it on yours before quoting them.

## Why it is this fast

The engine does a fixed amount of work per value: a few decode passes, then a set of regular expressions. There are no network calls, no database and no dependencies, so cost scales simply with how much input there is. Very long values are capped at 4,096 characters, which bounds the worst case.

## Reproduce it

```
node benchmark/speed.js
```
