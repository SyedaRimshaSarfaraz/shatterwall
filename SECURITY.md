# Security

Shatterwall is a learning project. Do not rely on it to protect a real website.

These are on purpose and are not vulnerabilities:

- The login on the page and `examples/vulnerable-bank.js` can be attacked. The example listens on `127.0.0.1` only and holds made-up data.
- Some attacks get past the rules. The README lists the known ones.

These are worth reporting:

- Text typed into the page runs as script in the page itself.
- A request crashes or freezes the server, or a rule takes a very long time on some input.
- A request gets through the server without being checked at all, for example because it is read differently by the shield and by the app behind it.
- A password or token appears in the log.

Please open an issue. If the problem could harm someone using the server, leave out the details and ask for a private way to send them.
