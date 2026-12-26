# How it fits together

```
                 src/engine.js   rules, decoding, scoring
                 /           \
        index.html            server/waf.js
        (challenge)           (proxy and middleware)
             |                      |
        src/sql.js            examples/vulnerable-bank.js
```

The page and the server share one engine, so a bypass found in the challenge also works against the server. One of the tests proves it.

## The path of one input

1. **Decode.** `normalise()` undoes URL encoding, overlong UTF-8, HTML entities and `\u0027` escapes, up to five layers. Full-width letters become normal ones.
2. **Prepare.** `views()` makes one copy per attack family. SQL comments are removed for the SQL rules, and `\` becomes `/` for the path rules.
3. **Score.** Every matching rule adds 2, 3 or 5 points.
4. **Decide.** Balanced blocks at 5 points and Strict blocks at 3.

## The path of one request through the server

1. Banned addresses are refused.
2. The whole body is read, with a size limit (1 MB) and a time limit (30 seconds). Compressed bodies are refused, because they cannot be checked as they are.
3. The path, query, cookies, selected headers and body are split into single values. JSON and form field names are checked too.
4. Values longer than 4,096 characters are checked in overlapping pieces.
5. The highest score decides. A blocked request gets a 403 with a request ID that also appears in the log.
6. Allowed requests are sent on with a corrected `Content-Length`, without hop-by-hop headers and with the real client address.

## Decisions worth questioning

| Decision | Reason | Cost |
|---|---|---|
| Regular expressions instead of a SQL parser | Every rule can be read and explained | Some valid SQL is missed, such as `'-0-'` |
| Points instead of one-match blocking | Weak signs can add up without blocking on their own | The limits have to be tuned |
| Each value gets its own score | A long form does not become suspicious by adding up small matches | An attack split over several fields scores lower |
| The whole body is read first | Nothing reaches the app before the check is done | More memory, and no streaming uploads |
| No dependencies | Anyone can read all of the code | HTTP details such as multipart are handled in a simple way |

## What an attacker can still do

- Use a trick with no rule. The README lists known ones.
- Find a difference between how the shield and the app read a request. Unusual multipart bodies are the likeliest place.
- Split a pattern across more than 256 characters inside a very long value.
- Hide the attack in a file, a WebSocket or a header that is not on the list.
- Change address to avoid a ban.

This is why the page ends with Fixed code. A parameterised query stops every login attack in the challenge without a single rule.
