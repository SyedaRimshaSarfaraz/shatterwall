# Shatterwall

## What it is
An educational, rule-based web application firewall (WAF) that is small enough to read in full. It ships as a single browser page with a live, genuinely injectable demo, and as a dependency-free Node reverse proxy / middleware that uses the exact same detection engine.

## Who it is for
Hiring managers, interviewers and peers looking at the author's portfolio. Secondary: students learning how web attacks and WAFs work. The viewer is technical or semi-technical and skeptical; they have seen many thin portfolio projects.

## The one mechanism
One detection engine (decode -> score -> decide) runs in three places at once: the browser demo, the server, and the benchmark. A bypass found by playing the demo also works against the server. The page shows the firewall's reasoning, not just a verdict.

## What this page must prove
That this is finished, honest engineering, not a toy: real detection (53 rules), an independent test against OWASP Juice Shop (blocks 9 of 10 working attacks, and openly shows the 1 it misses and why), 210 automated tests, zero dependencies.

## Voice
Honest, precise, confident without hype. Shows its limits on purpose. Not playful, not a game, not enterprise-marketing fluff.

## Author
Syeda Rimsha Sarfaraz. Built with AI assistance (stated openly).

## Non-negotiable content
- Live demo: break into a vulnerable bank login across four modes (no shield, balanced, strict, fixed code).
- "Inside your last request": the decode -> score breakdown for the viewer's own input.
- Evidence: the OWASP Juice Shop results table.
- Accuracy: the test wall across attack categories.
- Deploy: how to run it as a proxy / middleware.
- All 53 rules, readable, with the patterns.

## Constraints
- Static files, no build step. One detection engine shared everywhere. The 3D scene is plain WebGL2 with a non-WebGL fallback. Must work and read well on phone and desktop. For education only; not a production firewall.
