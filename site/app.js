/* Shatterwall: challenge, traffic and panels */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const toDemo = () => { const d = $("demo"); if (d) d.scrollIntoView({ block: "start" }); };
  const CORPUS = window.SHATTERWALL_CORPUS, OUTSIDE = window.SHATTERWALL_GOTESTWAF.filter(s => !s.tuned);
  const FIELDS = { login: ["username", "password"], search: ["search"], comment: ["comment"] };
  const STRIKES = 5, WINDOW_MS = 30000, BAN_MS = 20000;
  const pick = l => l[Math.floor(Math.random() * l.length)];
  const host = () => 1 + Math.floor(Math.random() * 254);

  // Text is always added with textContent, so payloads can never run in this page.
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  const state = { mode: "", tab: "login", n: { stop: 0, thru: 0, false: 0 }, won: new Set(), hints: 0, paused: false, surge: 0, events: [], strikes: {}, bans: {} };
  const scene = window.ShatterwallScene($("scene"), $("words"));
  const engineMode = () => state.mode === "strict" ? "strict" : "balanced";
  const shielded = () => state.mode === "balanced" || state.mode === "strict";

  // ---------- Sound (off until asked for) ----------
  let audio = null;
  function beep(kind) {
    if (!audio) return;
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    const [type, from, to, len, vol] = { stop: ["triangle", 1500 + Math.random() * 900, 500, .16, .07], thru: ["sawtooth", 150, 40, .5, .12], false: ["square", 330, 260, .12, .03] }[kind];
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + len);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
  }
  $("sound").onclick = () => {
    if (audio) { audio.close(); audio = null; } else audio = new (window.AudioContext || window.webkitAudioContext)();
    $("sound").textContent = audio ? "Sound on" : "Sound off";
    $("sound").setAttribute("aria-pressed", !!audio);
  };

  // ---------- Log and counters ----------
  const WORD = { stop: "Blocked", thru: "Got through", false: "False alarm", ok: "Allowed" };
  function record(kind, ip, text, why) {
    const now = new Date();
    if (kind !== "ok") { state.n[kind]++; $("n-" + kind).textContent = state.n[kind]; beep(kind); }
    state.events.push({ time: now.toISOString(), result: WORD[kind], ip, input: text, detail: why });
    if (state.events.length > 1000) state.events.shift();

    const li = el("li", kind);
    li.append(el("b", "", WORD[kind]), "  " + text);
    $("feed").append(li);
    while ($("feed").children.length > 3) $("feed").firstChild.remove();

    const row = el("div", "row " + kind), body = el("div");
    body.append(el("code", "", text), el("small", "", why));
    row.append(el("time", "", now.toLocaleTimeString([], { hour12: false })), el("b", "", WORD[kind]), el("span", "", ip), body);
    $("log").prepend(row);
    while ($("log").children.length > 120) $("log").lastChild.remove();
  }
  $("export").onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state.events, null, 2)], { type: "application/json" })), a = el("a");
    a.href = url; a.download = "shatterwall-log.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // ---------- Background traffic ----------
  const bots = [1, 2, 3, 4, 5].map(() => ({ ip: "198.51.100." + host() }));
  const attacks = CORPUS.filter(s => s.attack), normal = CORPUS.filter(s => !s.attack);

  function traffic() {
    const s = Math.random() < (state.surge ? .88 : .68) ? pick(attacks) : pick(normal);
    const bot = pick(bots), ip = s.attack ? bot.ip : "192.0.2." + host(), off = !shielded(), fixed = state.mode === "fixed";
    const r = Shatterwall.analyse(s.text, engineMode()), now = Date.now(), banned = !off && s.attack && state.bans[ip] > now;
    const stop = !off && (r.blocked || banned), ids = r.hits.map(h => h.id), shown = s.field === "password" ? "\u2022\u2022\u2022\u2022" : s.text;
    scene.fire({ text: shown, attack: s.attack && !fixed, stop, rules: ids, fast: state.surge > 0, onLand() {
      if (banned) record("stop", ip, shown, "Dropped. This address is banned.");
      else if (stop) record(s.attack ? "stop" : "false", ip, shown, "Score " + r.score + ". Rules: " + ids.join(", "));
      else if (s.attack && fixed) record("ok", ip, shown, "Reached the app and did nothing. The code treats it as plain text.");
      else if (s.attack) record("thru", ip, shown, off ? "The shield is off." : s.cat + " missed. Score " + r.score + " is below " + r.threshold + ".");
      else record("ok", ip, shown, "Normal request.");
    } });
    if (stop && s.attack && !banned) {
      const list = (state.strikes[ip] || []).filter(t => now - t < WINDOW_MS).concat(now);
      state.strikes[ip] = list;
      if (list.length >= STRIKES) { state.bans[ip] = now + BAN_MS; delete state.strikes[ip]; }
    } else if (banned && Math.random() < .5) bot.ip = "198.51.100." + host(); // real botnets rotate addresses
  }
  function loop() {
    const live = !document.hidden && scene.isVisible() && !state.paused;
    if (live && (state.surge || !scene.calm)) traffic();
    if (live && state.surge && !--state.surge) { $("surge").disabled = false; $("surge").textContent = "Replay attack burst"; }
    setTimeout(loop, state.surge ? 110 : 850 + Math.random() * 600);
  }
  $("surge").onclick = () => {
    if (state.paused) $("pause").click();
    state.surge = 90; $("surge").disabled = true; $("surge").textContent = "Replaying\u2026";
    toDemo();
  };
  $("pause").onclick = () => {
    state.paused = !state.paused;
    $("pause").setAttribute("aria-pressed", state.paused);
    $("pause").textContent = state.paused ? "Resume traffic" : "Pause traffic";
  };

  // ---------- Console ----------
  function say(cls, text) { $("result").className = cls; $("result").textContent = text; }
  const values = () => FIELDS[state.tab].map(f => ({ field: f, r: Shatterwall.analyse($(f).value, engineMode()) }));

  function preview() {
    const score = Math.max(...values().map(v => v.r.score)), limit = Shatterwall.THRESHOLDS[engineMode()], open = !shielded();
    $("fill").style.transform = "scaleX(" + Math.min(1, score / 10) + ")";
    $("mark").style.left = limit * 10 + "%";
    $("form").classList.toggle("over", score >= limit);
    $("form").classList.toggle("open", open);
    $("score").textContent = "Suspicion " + score + (open ? ". No shield is checking." : score >= limit ? ". Blocked at " + limit + "." : ". Allowed below " + limit + ".");
    const u = el("mark", "", $("username").value), p = el("mark", "", $("password").value);
    if (state.mode === "fixed") $("sql").replaceChildren("SELECT * FROM users WHERE username=? AND password=?\nValues: ", u, " and ", p);
    else $("sql").replaceChildren("SELECT * FROM users WHERE username='", u, "' AND password='", p, "'");
  }
  $("form").oninput = preview;

  const GOAL = {
    off: "No shield. Start here if SQL injection is new to you.",
    balanced: "Get in with a suspicion score under 5.",
    strict: "Same rules, lower limit. Stay under 3.",
    fixed: "No shield here either, but the login now uses a parameterised query. Try your best attack."
  };
  function setMode(m) {
    if (state.mode === m) return;
    state.mode = m; state.hints = 0;
    document.querySelectorAll("[data-mode]").forEach(b => { const on = b.dataset.mode === m; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; });
    scene.setShield(shielded(), m === "strict");
    say("", GOAL[m]);
    preview(); wall();
  }
  const modes = [...document.querySelectorAll("[data-mode]")];
  modes.forEach((b, i) => {
    b.onclick = () => setMode(b.dataset.mode);
    b.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const n = modes[(i + d + modes.length) % modes.length]; n.click(); n.focus(); } };
  });

  const TABS = Object.keys(FIELDS);
  function setTab(t) {
    state.tab = t;
    TABS.forEach(x => { $("f-" + x).hidden = x !== t; $("t-" + x).setAttribute("aria-selected", x === t); $("t-" + x).tabIndex = x === t ? 0 : -1; });
    $("form").setAttribute("aria-labelledby", "t-" + t);
    preview();
  }
  TABS.forEach((t, i) => {
    $("t-" + t).onclick = () => setTab(t);
    $("t-" + t).onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = TABS[(i + d + 3) % 3]; setTab(n); $("t-" + n).focus(); } };
  });

  function load(s) {
    // A one-line text box drops line breaks, so they are sent URL-encoded
    s = { ...s, text: s.text.replace(/\r/g, "%0d").replace(/\n/g, "%0a") };
    const tab = TABS.find(t => FIELDS[t].includes(s.field));
    setTab(tab);
    if (tab === "login") {
      $("username").value = s.field === "username" ? s.text : "ali";
      $("password").value = s.field === "password" ? s.text : "x";
      // Some tricks only work when both fields carry them
      if (s.attack && !ShatterwallSQL.login(s.text, "x").ok && ShatterwallSQL.login(s.text, s.text).ok) $("password").value = s.text;
    } else $(s.field).value = s.text;
    preview();
  }
  $("random").onclick = () => load(pick(CORPUS.filter(s => FIELDS[state.tab].includes(s.field) && s.attack && !s.known)));

  const HINTS = {
    fixed: ["The query is sent first, with ? where the values go. Your text arrives separately.", "Compare the query above with the one in the other modes. Can you still change it?", "There is no trick to find. This is the real fix, and it needs no shield."],
    off: ["Your text sits inside quotes in the query. What happens if you type a quote?", "Close the quote, then use two dashes to hide everything after it.", "Username: admin'--"],
    balanced: ["The shield looks for comparisons such as 1=1, and for quotes followed by comments.", "Does a condition need a comparison to be true? SQL has a word for it.", "Username: ' OR true OR '"],
    strict: ["Strict uses the same rules with a lower limit. Aim for a score of 0.", "MySQL turns text into the number 0 when you do arithmetic on it.", "Put '-0-' in both fields."]
  };
  $("hint").onclick = () => { setTab("login"); const h = HINTS[state.mode]; say("", h[Math.min(state.hints++, 2)]); };

  // What would happen in a real app, and the fix that belongs in its code
  const IMPACT = {
    "SQL Injection": ["The query was rewritten.", "Use parameterised queries."],
    "Cross-Site Scripting": ["Your script would run for every visitor.", "Escape output and set a content security policy."],
    "Path Traversal": ["The server would hand over a private file.", "Look files up by ID, never by a path from the user."],
    "Command Injection": ["The server would run your command.", "Keep user input away from the shell."],
    "Template Injection": ["The server would run your expression.", "Pass user text to templates as data, never as template source."],
    "NoSQL Injection": ["The database would run your operator.", "Check that each value is a plain string before the query."],
    "XML External Entity": ["The parser would fetch a file or address for you.", "Turn off external entities in the XML parser."],
    "Header Injection": ["You could add your own headers to the reply or mail.", "Remove line breaks from anything that goes into a header."],
    "Request Forgery": ["The server would open an internal address for you.", "Allow only known hosts for outgoing requests."],
    "Object Injection": ["You could change objects the app trusts.", "Never load serialised objects from users, and reject __proto__ keys."],
    "LDAP Injection": ["The directory search was rewritten.", "Escape LDAP special characters."],
    "Filter Evasion": ["A hidden character would make the real attack invisible to the filter.", "Reject requests that contain null bytes or zero-width characters, and resolve the real path before checking it."]
  };

  $("form").onsubmit = e => {
    e.preventDefault();
    const mode = state.mode, tab = state.tab, fixed = mode === "fixed", open = !shielded();
    const res = values(), top = res.slice().sort((a, b) => b.r.score - a.r.score)[0], text = $(FIELDS[tab][0]).value || "(empty)";
    const flagged = res.some(v => v.r.blocked), stop = !open && flagged;
    const listed = attack => CORPUS.concat(OUTSIDE).find(s => s.attack === attack && res.some(v => v.r.raw === s.text));
    const known = listed(true), harmless = !known && !!listed(false), cat = (known && known.cat) || top.r.category || "SQL Injection";
    const [damage, fix] = IMPACT[cat] || IMPACT["SQL Injection"];
    const sql = tab === "login" ? ShatterwallSQL[fixed ? "loginSafe" : "login"]($("username").value, $("password").value) : null;
    const leaked = !stop && sql && sql.injected ? sql.rows : [];
    let kind = "ok", cls = "", msg;
    if (stop) {
      kind = harmless ? "false" : "stop"; cls = "stop";
      msg = (harmless ? "Blocked by mistake. That text is harmless." : "Blocked. " + top.r.hits[0].why + ".") + "\nSuspicion " + top.r.score + ", limit " + top.r.threshold + ".";
    } else if (fixed && sql) {
      msg = sql.ok ? "Correct login for " + sql.user + "." : "Wrong username or password.\n" + (known || flagged ? "The database only compared your text. It never ran it." : "Now try an attack that worked before.");
    } else if (fixed) msg = known || flagged ? "It arrived and did nothing. " + fix : "Accepted as a normal request.";
    else if (sql && sql.injected) {
      kind = "thru"; cls = sql.user === "admin" ? "win" : "hit";
      msg = "You are in as " + sql.user + ". " + (cls === "win" ? "No password needed." : "Now get in as admin.") + (leaked.length > 1 ? "\nThe query leaked " + leaked.length + " rows. They are listed below." : mode === "off" ? "\nNow try it with the shield up." : "\nThe " + mode + " shield let it pass.");
    } else if (sql && sql.ok) msg = "Correct login for " + sql.user + ". No break-in there.";
    else if (sql && sql.error) msg = "Database error: " + sql.error + ".\nYour input reached the query. Now make the query complete.";
    else if (sql) msg = known || flagged ? "It passed, but the query matched no user.\nCheck the password half of the query." : "Wrong username or password.";
    else if (known || (open && flagged)) { kind = "thru"; cls = "hit"; msg = (open ? "Straight through. " : "The shield missed it. ") + damage + "\nFix: " + fix; }
    else msg = "Accepted as a normal request.";

    say("", "Sending\u2026");
    xray(res, stop ? "Blocked." : !open ? "Let through. That does not prove it was safe." : fixed ? "Not checked, and not needed. The fixed code treats this as plain text." : "Not checked. This is what the shield would have seen.", leaked, (known || flagged) && fix);
    scene.fire({ text, attack: kind === "stop" || kind === "thru", stop, rules: top.r.hits.map(h => h.id), mine: true, onLand() {
      say(cls, msg);
      record(kind, "you", text, msg.replace(/\n/g, " "));
      if (cls !== "win") return;
      state.won.add(mode);
      const b = modes.find(x => x.dataset.mode === mode); b.classList.add("won"); b.lastChild.textContent = "Bypassed";
      if (state.won.size === 3) say("win", "You bypassed all three settings. No request filter can save this login.\nFixed code shows what does.");
    } });
  };

  // ---------- Inside the last request ----------
  /* Shows text with the parts that matched a rule marked */
  function marked(text, hits) {
    const pre = el("pre"), spans = [];
    hits.forEach(h => { const i = h.match ? text.indexOf(h.match) : -1; if (i >= 0) spans.push([i, i + h.match.length]); });
    let at = 0;
    spans.sort((a, b) => a[0] - b[0]).forEach(([from, to]) => {
      from = Math.max(from, at);
      if (to <= from) return;
      pre.append(text.slice(at, from), el("mark", "", text.slice(from, to)));
      at = to;
    });
    pre.append(text.slice(at) || (text ? "" : "(empty)"));
    return pre;
  }
  function xray(res, verdict, leaked, fix) {
    const box = $("xray");
    box.replaceChildren(el("p", "verdict", verdict));
    res.filter((v, i) => i === 0 || v.r.hits.length).forEach(({ field, r }) => {
      const flow = el("div", "flow"), a = el("div"), b = el("div"), c = el("div"), n = r.steps.length;
      a.append(el("h3", "", "What arrived in " + field), el("pre", "", r.raw.slice(0, 2000) || "(empty)"));
      b.append(el("h3", "", n ? "After " + n + " decoding step" + (n > 1 ? "s" : "") : "Nothing was hidden by encoding"), marked(r.text.slice(0, 2000), r.hits));
      c.append(el("h3", "", r.hits.length ? "Score " + r.score + " from " + r.hits.length + " rule" + (r.hits.length > 1 ? "s" : "") : "No rule matched"));
      const ul = el("ul", "hits");
      r.hits.forEach(h => { const li = el("li"), d = el("div"); d.append(el("small", "", h.id), h.why + " ", el("code", "", h.match)); li.append(el("strong", "", "+" + h.points), d); ul.append(li); });
      if (r.hits.length) c.append(ul);
      flow.append(a, b, c); box.append(flow);
    });
    const after = el("div", "after");
    if (leaked.length) {
      const d = el("div"), t = el("table", "leak"), head = el("tr"), body = el("tbody");
      ShatterwallSQL.COLUMNS.forEach(c => { const th = el("th", "", c); th.scope = "col"; head.append(th); });
      leaked.forEach(row => { const tr = el("tr"); row.forEach(v => tr.append(el("td", "", v === null ? "NULL" : v))); body.append(tr); });
      const th = el("thead"); th.append(head); t.append(th, body);
      d.append(el("h3", "", "What the database returned"), t); after.append(d);
    }
    if (fix) { const d = el("div"); d.append(el("h3", "", "The fix in the app's own code"), el("p", "", fix)); after.append(d); }
    if (after.children.length) box.append(after);
  }

  // ---------- Test wall ----------
  let wallRun = 0, wallSet = "outside", wallSeen = scene.calm;
  const SETS = {
    outside: { list: OUTSIDE, note: "These come from GoTestWAF, a public tool for testing firewalls. The rules were tuned on a different part of its samples, and these were kept back for scoring." },
    own: { list: CORPUS, note: "These samples and the rules were written together, so read this as a regression test and not as real-world accuracy." }
  };
  const LABEL = { caught: "Attack blocked", missed: "Attack missed", wrong: "Harmless text blocked", passed: "Harmless text allowed" };
  function wall() {
    if (!wallSeen) return;
    const run = ++wallRun, m = engineMode(), { list, note } = SETS[wallSet], box = $("wall"), rows = {}, jobs = [];
    box.replaceChildren(); $("setnote").textContent = note; $("readout").textContent = "Point at a tile to read it.";
    const names = [...new Set(list.filter(s => s.attack).map(s => s.cat))].map(c => [c, list.filter(s => s.cat === c)]).sort((a, b) => b[1].length - a[1].length);
    names.push(["Harmless text", list.filter(s => !s.attack)]);
    names.forEach(([name, items]) => {
      const line = el("div", "line"), tiles = el("div", "tiles"), count = el("span");
      line.append(el("b", "", name), count, tiles); box.append(line);
      rows[name] = { good: 0, of: items.length, count };
      items.forEach(s => {
        const b = el("button");
        b.onmouseenter = b.onfocus = () => { $("readout").textContent = s.text; };
        b.onclick = () => {
          if (s.where) { $("readout").textContent = s.text + "\nThis one arrives in a User-Agent header, so it cannot be typed into a form."; return; }
          load(s); toDemo(); $(s.field).focus({ preventScroll: true });
        };
        tiles.append(b); jobs.push({ s, b, row: rows[name] });
      });
    });
    const r = Shatterwall.benchmark(list, m);
    $("sum").textContent = (m === "strict" ? "Strict" : "Balanced") + " blocks " + r.caught + " of " + r.attacks + " attacks and stops " + r.falseAlarms + " of " + r.benign + " harmless texts by mistake.";
    const one = i => {
      if (run !== wallRun || i >= jobs.length) return;
      const { s, b, row } = jobs[i], blocked = Shatterwall.analyse(s.text, m, s.where).blocked;
      const cls = s.attack ? (blocked ? "caught" : "missed") : blocked ? "wrong" : "passed";
      if (cls === "caught" || cls === "passed") row.good++;
      row.count.textContent = row.good + "/" + row.of;
      b.className = cls; b.setAttribute("aria-label", LABEL[cls] + ": " + s.text);
      if (scene.calm) one(i + 1); else setTimeout(one, 9, i + 1);
    };
    one(0);
  }
  document.querySelectorAll("[data-set]").forEach((b, i, all) => {
    b.onclick = () => { wallSet = b.dataset.set; all.forEach(x => x.setAttribute("aria-pressed", x === b)); wall(); };
  });
  if (!scene.calm) new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); wallSeen = true; wall(); } }, { rootMargin: "0px 0px -120px" }).observe($("accuracy"));

  // ---------- Rules ----------
  $("rulecount").textContent = Shatterwall.RULES.length;
  { const n = $("c-rules"); if (n) n.textContent = Shatterwall.RULES.length; }
  const rows = Shatterwall.RULES.map(r => {
    const tr = el("tr"), why = el("td", "", r.why);
    why.append(el("small", "", r.cat));
    tr.append(el("td", "", r.id), el("td", "", r.points), why, el("td", "", r.re.source));
    $("rules").tBodies[0].append(tr);
    return { tr, text: (r.id + " " + r.cat + " " + r.why).toLowerCase() };
  });
  const none = el("tr"), cell = el("td", "", "No rule matches that filter.");
  cell.colSpan = 4; none.append(cell); none.hidden = true; $("rules").tBodies[0].append(none);
  $("filter").oninput = () => {
    const q = $("filter").value.trim().toLowerCase();
    let shown = 0;
    rows.forEach(r => { r.tr.hidden = !r.text.includes(q); if (!r.tr.hidden) shown++; });
    none.hidden = shown > 0;
  };

  // ---------- Feature table: rule families ----------
  (function families() {
    const body = document.querySelector("#families tbody");
    if (!body) return;
    const order = [], seen = {};
    Shatterwall.RULES.forEach(r => { if (!seen[r.cat]) { seen[r.cat] = { cat: r.cat, n: 0 }; order.push(seen[r.cat]); } seen[r.cat].n++; });
    const example = cat => { const s = (window.SHATTERWALL_CORPUS || []).find(x => x.attack && x.cat === cat); return s ? s.text : ""; };
    order.sort((a, b) => b.n - a.n).forEach(f => {
      const tr = el("tr"), ex = el("td"), c = el("code", "", example(f.cat));
      ex.append(c);
      tr.append(el("td", "", f.cat), el("td", "", f.n + (f.n === 1 ? " rule" : " rules")), ex);
      body.append(tr);
    });
  })();

  // ---------- Evidence: Juice Shop results ----------
  (function evidence() {
    const body = $("evidence-rows"), data = window.SHATTERWALL_JUICE;
    if (!body || !data) return;
    data.forEach(r => {
      const tr = el("tr"), works = el("td"), v = el("td", "v " + (r.wafBlocks ? "b" : "m"), r.wafBlocks ? "Blocked" : "Missed");
      if (r.worksOnBareApp) works.textContent = "Yes"; else works.append(el("span", "soft", "App stops it"));
      tr.append(el("td", "", r.attack), el("td", "", r.category), works, v);
      body.append(tr);
    });
  })();

  // ---------- Nav: sticky border + current section ----------
  (function nav() {
    const bar = document.querySelector(".nav");
    addEventListener("scroll", () => bar.classList.toggle("stuck", scrollY > 8), { passive: true });
    bar.classList.toggle("stuck", scrollY > 8);
    const links = [...document.querySelectorAll(".nav nav a")];
    const map = links.map(a => ({ a, sec: document.querySelector(a.getAttribute("href")) })).filter(x => x.sec);
    if (!map.length) return;
    const spy = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) { const m = map.find(x => x.sec === e.target); map.forEach(x => x.a.removeAttribute("aria-current")); if (m) m.a.setAttribute("aria-current", "true"); } });
    }, { rootMargin: "-45% 0px -50% 0px" });
    map.forEach(x => spy.observe(x.sec));
  })();

  // ---------- Start ----------
  setTab("login");
  setMode("balanced");
  loop();
  xray([{ field: "username", r: Shatterwall.analyse("%2527%2520OR%25201%253D1--", "balanced") }], "An example until you send your own: an attack hidden under two layers of encoding.", [], IMPACT["SQL Injection"][1]);
  if (innerWidth > 1000) $("username").focus({ preventScroll: true });
})();
