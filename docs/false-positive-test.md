# Normal-traffic test: does it let real users through?

Blocking attacks is only half of a firewall's job. If it also blocks ordinary requests, nobody can use the site. This test measures the **false-alarm rate**: how often Shatterwall blocks traffic that is not an attack.

## Method

A set of realistic benign inputs — the kind people actually type while browsing and shopping — is scored through the same `src/engine.js`. None are attacks. Many are deliberately awkward, the sort of thing that trips up a careless firewall:

- Names with apostrophes and accents: `O'Brien`, `D'Angelo`, `Renée Dubois`
- Searches that mention attack words harmlessly: `best SQL tutorial for beginners`, `order by phone`, `union jack t-shirt`, `how to write a script for a play`
- Reviews with punctuation and symbols: `It broke after a week -- disappointed.`, `step 1 && step 2`, `Love it <3`
- Prices and maths: `2 + 2 = 4`, `is 3 > 2?`, `15% off`
- File names, emails, URLs and JSON bodies that a normal app sends
- Real desktop and mobile browser User-Agent strings

## Result

| Mode | Passed | False alarms |
|---|---|---|
| Balanced | 64 / 64 | 0 (0.0%) |
| Strict | 64 / 64 | 0 (0.0%) |

Every benign input passed in both modes. That is the point of scoring rather than keyword-matching: a lone apostrophe or the word "select" is a weak signal that never reaches the threshold on its own, so ordinary text gets through while a real injection — which stacks several signals — does not.

This is a small, hand-picked set, so it shows the engine is **not obviously trigger-happy**; it does not prove a 0% rate on all real traffic. The honest caveat still holds: Balanced will block some unusual-but-harmless text (for example, "The parliament's union select committee met today"), which is why the project recommends running in monitor mode first to find false alarms before blocking anything.

## Reproduce it

```
node benchmark/normal-traffic.js
```

The inputs are listed in [`benchmark/normal-traffic.js`](../benchmark/normal-traffic.js); add your own to test traffic that matters to you.
