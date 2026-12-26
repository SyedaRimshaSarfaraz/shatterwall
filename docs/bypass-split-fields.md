# A bypass found in Shatterwall: splitting an injection across two fields

This is a weakness found in Shatterwall itself, written up the same way a real finding would be: what it is, how to reproduce it, why it happens, and how to fix it. It was found with AI assistance while probing the engine, and it is kept here on purpose — a firewall you can read should be honest about where it fails.

## The finding

Shatterwall scores **each request value on its own**. A SQL injection can be split so that neither half looks dangerous by itself, yet the two halves join into a working attack once the application glues them into one query. Both halves pass Shatterwall in **Balanced and Strict** mode, and the login still falls.

The vulnerable login builds its query like this:

```
username = '<username>' AND password = '<password>'
```

Send these two values:

| Field | Value | Balanced score | Strict score |
|---|---|---|---|
| username | `admin'/*` | 0 | 0 |
| password | `*/-- -` | 0 | 0 |

The assembled query becomes:

```
username = 'admin'/*' AND password = '*/-- -'
```

The `/* … */` swallows `' AND password = '`, and `-- ` comments out the trailing quote. What runs is just `username = 'admin'`, so the app logs you in as **admin** without a password. For contrast, the obvious one-field version `admin'-- ` scores 7 and is blocked.

## Reproduce it

```
# Score each field on its own — both come back clean:
node server/cli.js scan "admin'/*"      # ALLOWED  score 0, limit 5
node server/cli.js scan "*/-- -"        # ALLOWED  score 0, limit 5

# Confirm the combined query logs in as admin:
node -e "console.log(require('./src/sql.js').login(\"admin'/*\", '*/-- -'))"
# -> { ok: true, user: 'admin', injected: true, ... }
```

In the browser demo: choose **Balanced**, put `admin'/*` in Username and `*/-- -` in Password, and press *Send request*. Nothing is blocked, and you are in.

It also gets past the Node proxy. `server/waf.js` flattens the request into a list of values and checks each one separately (`collect()` then `check()`), blocking only if a **single** value reaches the threshold. Two values of score 0 never trigger it.

## Why it happens

The engine is stateless and per-value by design: `analyse()` sees one string at a time. That keeps it simple and fast, but it means Shatterwall never sees the sentence the application actually builds. Any attack whose signature only appears **after** the values are concatenated is invisible to it. This is a known limit of pattern-matching WAFs, not a bug in a single rule — adding one more regex would not close it, because the attacker can keep moving the boundary.

## How to fix it

1. **Fix the application (the real fix).** Use a parameterised query so input is only ever compared as a value, never parsed as SQL. Shatterwall ships this as `loginSafe()` in `src/sql.js`; with it, both payloads above simply fail to log in, firewall or no firewall. A WAF is a safety net, not the lock.
2. **Harden the firewall (defence in depth).** Also score a **combined view** of related values from the same request (for example, all body fields joined) in addition to each value alone, so a split payload still presents its signature somewhere. This raises false alarms and cost, so it belongs behind monitor mode and tuning — which is exactly why fixing the code matters more.

## Takeaway

Shatterwall blocks the attacks people usually throw at a login, but it cannot see an injection an attacker spreads across several fields, because it judges each value in isolation. The dependable fix lives in the application's use of parameterised queries; the firewall is a second line, not the first.
