# Testing Shatterwall against OWASP Juice Shop

Shatterwall's own benchmark uses payloads chosen by the same people who wrote the rules. That is useful for catching regressions, but it cannot say how the firewall does against attacks aimed at a real application. This test does that. It puts Shatterwall in front of [OWASP Juice Shop](https://github.com/juice-shop/juice-shop), a deliberately vulnerable web app built for security practice, and runs real attacks against it.

## Method

Each attack is sent twice:

1. **Straight to Juice Shop**, to confirm the attack actually works. An attack the app already stops proves nothing about the firewall.
2. **Through Shatterwall**, running as a reverse proxy in monitor mode, so every request still reaches the app and the firewall only records its verdict.

The script is [`benchmark/juice-shop.js`](../benchmark/juice-shop.js) and the raw results are in [`benchmark/juice-shop-results.json`](../benchmark/juice-shop-results.json). To reproduce it:

```
# 1. Download and start Juice Shop (any recent release works)
curl -L -o juice.tgz https://github.com/juice-shop/juice-shop/releases/download/v20.5.0/juice-shop-20.5.0_node22_linux_x64.tgz
tar xzf juice.tgz && cd juice-shop_20.5.0
PORT=3100 NODE_ENV=unsafe node build/app &

# 2. From the Shatterwall folder
node benchmark/juice-shop.js
```

## Results

Eleven attacks were tried, across six categories. Ten of them work against the bare app. Shatterwall blocks nine of those ten.

| Attack | Category | Works on bare app | Shatterwall |
|---|---|---|---|
| Sign in as an admin (`' OR 1=1--`) | SQL injection | Yes | Blocked |
| Log in as a named user | SQL injection | Yes | Blocked |
| Steal every user's credentials (UNION) | SQL injection | Yes | Blocked |
| Dump the database schema (UNION) | SQL injection | Yes | Blocked |
| Update every product review at once | NoSQL injection | Yes | Blocked |
| Make the server sleep | NoSQL injection | Yes | Blocked |
| Reflected XSS | Cross-site scripting | Yes | Blocked |
| Read a sensitive backup via poison null byte | Path traversal | Yes | Blocked |
| Climb out of the web root (`../../etc/passwd`) | Path traversal | No (the app stops it) | Blocked |
| Open redirect, allowlist bypass | Request forgery | Yes | **Missed** |
| Scanner traffic (sqlmap User-Agent) | Attack tool | Yes | Blocked |

## What the test changed

The first run missed the **poison null byte** attack. The request `/ftp/coupons_2013.md.bak%2500.md` reads an encrypted backup file that is supposed to be off limits. The `%2500` decodes to a null byte, which many file systems treat as the end of the name, so `secret.bak\0.md` reads `secret.bak`. Shatterwall decoded and then stripped the null byte, which left a harmless-looking `.md` request with no `../` to match.

The fix is rule **EVA-001**: a null byte, or a zero-width character hidden inside a word, is treated as an attack on its own, because normal requests never contain one. After the fix the same request is blocked, and ordinary traffic still passes.

## The attack Shatterwall still misses

The **open redirect** gets through. The request is `/redirect?to=https://evil.example/phish?x=https://github.com/juice-shop/juice-shop`. Juice Shop only means to redirect to addresses on a short allowlist, but it checks by looking for an allowlisted address *anywhere* in the value, so adding one as a query parameter is enough. The browser is then sent to `evil.example`.

Shatterwall misses this on purpose rather than by oversight. The value is a well-formed external URL, and real applications pass external URLs around all the time. A rule broad enough to catch this redirect would block ordinary links and produce constant false alarms. This is the clearest example of the project's main point:

> A firewall is an extra layer. The real fix for an open redirect is in the application: only redirect to addresses you control, and compare the whole value, not a substring. No pattern in the firewall replaces that.

## What this shows and does not show

- It shows Shatterwall blocks the common injection and scripting attacks that a signature firewall is expected to catch, on a real target it had never seen.
- It does not show that Shatterwall is safe to rely on. It is one test against one practice app, the sample is small, and an attacker who studies the rules can still find gaps, as the open redirect shows.
- For a real site, use a maintained firewall such as ModSecurity or Coraza with the OWASP Core Rule Set, and fix the vulnerabilities in the application itself.
