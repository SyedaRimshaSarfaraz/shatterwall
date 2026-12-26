/*
 * Shatterwall detection engine
 * No dependencies. Works in the browser (window.Shatterwall) and in Node (require).
 * The page, the server in server/ and the benchmark all run this same file.
 *
 * How it works:
 *   1. normalise() removes layers of encoding, so %2527 or &#39; become '
 *   2. views() builds one cleaned copy of the input per attack family
 *   3. every rule that matches adds points to an anomaly score
 *   4. the request is blocked when the score reaches the threshold
 */
(function (root) {
  "use strict";

  const THRESHOLDS = { balanced: 5, strict: 3 };
  const MAX_LENGTH = 4096;
  const MAX_DECODE_PASSES = 5;

  const EVENTS = "on(?:error|load\\w*|(?:dbl|aux)?click|mouse\\w+|focus\\w*|blur|key\\w+|toggle|pointer\\w+|animation\\w+|transition\\w+|begin|end|start|finish|input|change|submit|wheel|scroll\\w*|drag\\w*|drop|copy|cut|paste|resize|touch\\w+)";
  const CLEAR_CMDS = "(?:whoami|uname|wget|curl|ncat|netcat|bash|powershell|ifconfig|nslookup|chmod|certutil)";
  const WORDY_CMDS = "(?:ls|cat|id|sh|nc|ps|rm|cp|mv|ping|sleep|env|echo|dir|type|set)";
  const LANGS = "(?:php|python3?|perl|ruby|node)";
  const BIN = "(?:\\/(?:usr\\/)?(?:local\\/)?s?bin\\/)?";
  const CMD_ARGS = "\\s+(?:[-\\/~$*]|\\.{1,2}\\/|\\S*\\/|[\\w-]+\\.[a-z]{2,4}\\b|\\d+(?:\\.\\d+){3})";

  // points: 5 = enough to block alone, 3 = suspicious, 2 = weak hint
  const RULES = [
    { id: "SQL-101", cat: "SQL Injection", points: 5, view: "sql", why: "Quote followed by an always-true comparison",
      re: /['"`]\s*\)*\s*(?:\b(?:or|and|xor)\b|\|\||&&)\s*\(*\s*(?:not\s+)?['"]?[\w.]*['"]?\s*(?:=|<|>|!=|(?:not\s+)?(?:like|regexp|rlike)\b|in\s*\(|is\s+(?:not\s+)?null\b)/i },
    { id: "SQL-102", cat: "SQL Injection", points: 5, view: "sql", why: "Numeric tautology such as OR 1=1",
      re: /(?:\b(?:or|and|xor)\b|\|\||&&)\s*\(*\s*\d+\s*(?:=|<|>|!=)\s*\d+/i },
    { id: "SQL-103", cat: "SQL Injection", points: 5, view: "sql", why: "Quote, OR, then a comment that hides the rest of the query",
      re: /['"]\s*\)*\s*(?:\bor\b|\|\|)\s*[\w'"()]+\s*(?:--|#)/i },
    { id: "SQL-104", cat: "SQL Injection", points: 5, view: "sql", why: "UNION SELECT used to read other tables",
      re: /\bunion\b\s*(?:all\b|distinct\b)?\s*\(*\s*select\b/i },
    { id: "SQL-105", cat: "SQL Injection", points: 5, view: "sql", why: "Quote closed and followed by a SQL comment",
      re: /'\s*\)*\s*;?\s*(?:--|#)/ },
    { id: "SQL-106", cat: "SQL Injection", points: 2, view: "sql", why: "Input ends with a SQL comment marker",
      re: /(?:--|#)\s*$/ },
    { id: "SQL-107", cat: "SQL Injection", points: 5, view: "sql", why: "Second SQL statement added after a semicolon",
      re: /;\s*(?:drop\s+(?:table|database|view|user)\b|delete\s+from\b|insert\s+into\b|update\s+\w+\s+set\b|truncate\s+table\b|alter\s+(?:table|user)\b|exec(?:ute)?\s+\w+)/i },
    { id: "SQL-108", cat: "SQL Injection", points: 5, view: "sql", why: "Time delay used for blind SQL injection",
      re: /\b(?:pg_)?sleep\s*\(\s*\d+(?:\.\d+)?\s*\)|\bbenchmark\s*\(\s*\d+\s*,|\bwaitfor\s+delay\b/i },
    { id: "SQL-109", cat: "SQL Injection", points: 3, view: "sql", why: "Database metadata name",
      re: /\binformation_schema\b|\bsysobjects\b|@@version\b|\bxp_cmdshell\b|\bsqlite_master\b/i },
    { id: "SQL-110", cat: "SQL Injection", points: 5, view: "sql", why: "Database function used to leak data",
      re: /\b(?:extractvalue|updatexml|load_file|group_concat)\s*\(/i },
    { id: "SQL-111", cat: "SQL Injection", points: 5, view: "sql", why: "Quote followed by ORDER BY or a subquery",
      re: /['"]\s*\)*\s*(?:order\s+by\s+\d+|(?:(?:and|or)\b|\|\|)\s*\(*\s*(?:(?:select|exists|ascii|substr(?:ing)?|length|if)\s*\(?|(?:json_\w+|char|concat|version|database|convert|cast|updatexml)\s*\())/i },
    { id: "SQL-112", cat: "SQL Injection", points: 5, view: "sql", why: "T-SQL variable or stored procedure",
      re: /\bdeclare\s+@\w+\s+\w+|\bexec(?:ute)?\s+(?:master\b|sp_\w+|xp_\w+)/i },

    { id: "XSS-201", cat: "Cross-Site Scripting", points: 5, view: "text", why: "Script tag",
      re: /<\s*\/?\s*script\b/i },
    { id: "XSS-202", cat: "Cross-Site Scripting", points: 5, view: "text", why: "HTML tag with an inline event handler",
      re: /<[a-z!\/][^>]*[\s\/"']on[a-z]{3,}\s*=/i },
    { id: "XSS-203", cat: "Cross-Site Scripting", points: 5, view: "text", why: "Quote used to break out and add an event handler",
      re: new RegExp("[\"'](?:[^<>]{0,200}[\\s\\/\"'])?" + EVENTS + "\\s*=", "i") },
    { id: "XSS-204", cat: "Cross-Site Scripting", points: 5, view: "scheme", why: "Script URL inside a link or attribute",
      re: /(?:^\s*(?!javascript:\s+[a-z]+\s+[a-z])|(?:href|src|action|formaction|data|content)\s*=\s*["']?\s*)(?:javascript:|vbscript:|data:\s*text\/html)/i },
    { id: "XSS-205", cat: "Cross-Site Scripting", points: 3, view: "scheme", why: "The text javascript: appears",
      re: /javascript:/i },
    { id: "XSS-206", cat: "Cross-Site Scripting", points: 5, view: "text", why: "Active HTML element",
      re: /<\s*(?:iframe|svg|object|embed|base|meta|form|math|link|style|template)\b/i },
    { id: "XSS-207", cat: "Cross-Site Scripting", points: 3, view: "text", why: "HTML media or link element",
      re: /<\s*(?:img|video|audio|details|a|input|button|body|marquee)\b[^>]*>/i },
    { id: "XSS-208", cat: "Cross-Site Scripting", points: 3, view: "text", why: "JavaScript call or browser object",
      re: /\bdocument\.(?:cookie|location|write)|\bwindow\.location|\b(?:alert|prompt|confirm|eval|fetch|atob)\s*\(\s*(?:['"`\d\/]|document\b)/i },
    { id: "XSS-209", cat: "Cross-Site Scripting", points: 5, view: "text", why: "Quote closed and followed by a JavaScript call",
      re: /['"]\s*[-;+*,|&]+\s*(?:alert|prompt|confirm|eval|fetch)\s*\(/i },
    { id: "XSS-210", cat: "Cross-Site Scripting", points: 5, view: "text", why: "JavaScript call written indirectly to avoid filters",
      re: /\(\s*(?:alert|prompt|confirm|eval)\s*\)\s*\(|\b(?:alert|prompt|confirm|eval)\s*\.\s*(?:call|apply|bind)\s*\(|\bconstructor\s*\(\s*['"`]/i },
    { id: "XSS-211", cat: "Cross-Site Scripting", points: 5, view: "text", why: "Event handler that calls a function",
      re: /[\s+\/]on(?:error|load|click|focus|mouseover|toggle|wheel)\s*=\s*[\w.]+\s*[(`]/i },

    { id: "PATH-301", cat: "Path Traversal", points: 5, view: "path", why: "Repeated ../ to climb out of the folder",
      re: /(?:\.{2,}\/+){2,}/ },
    { id: "PATH-302", cat: "Path Traversal", points: 3, view: "path", why: "Single ../ sequence",
      re: /\.\.\// },
    { id: "PATH-303", cat: "Path Traversal", points: 5, view: "path", why: "Sensitive system file",
      re: /\/etc\/(?:passwd|shadow|group|hosts|sudoers)\b|\/proc\/self\/|\bwindows\/(?:win\.ini|system32)\b|\bboot\.ini\b/i },
    { id: "PATH-304", cat: "Path Traversal", points: 3, view: "path", why: "Application secret file",
      re: /\bwp-config\.php\b|(?:^|[\/\s])\.env\b|\.git\/config\b|\bid_rsa\b|\.htpasswd\b/i },
    { id: "PATH-305", cat: "Path Traversal", points: 3, view: "path", why: "Absolute server path",
      re: /(?:^|[\s=])\/(?:var|home|root|usr|opt)\/\S+/i },
    { id: "PATH-306", cat: "Path Traversal", points: 5, view: "text", why: "File or PHP stream wrapper",
      re: /\b(?:php|file|expect|phar|zip):\/\//i },
    { id: "PATH-307", cat: "Path Traversal", points: 5, view: "path", why: "Windows network share or user profile file",
      re: /\/\/[\w.:-]+\/[a-z]\$\/|\bntuser\.dat\b/i },

    { id: "CMD-401", cat: "Command Injection", points: 5, view: "cmd", why: "System command chained onto the input",
      re: new RegExp("(?:;|\\|\\|?|&&?|\\n)\\s*" + BIN + CLEAR_CMDS + "\\b", "i") },
    { id: "CMD-402", cat: "Command Injection", points: 5, view: "cmd", why: "Chained command with arguments, or at the end of the input",
      re: new RegExp("(?:;|\\|\\|?|&&|\\n)\\s*" + BIN + WORDY_CMDS + "(?:\\s*(?:$|[;|&><])|" + CMD_ARGS + ")|(?:;|\\|\\|?|&&?|\\n)\\s*" + BIN + LANGS + CMD_ARGS + "|&\\s*" + BIN + WORDY_CMDS + CMD_ARGS + "|(?:;|\\||&)\\s*sleep\\s+\\d", "i") },
    { id: "CMD-403", cat: "Command Injection", points: 5, view: "cmd", why: "Command substitution",
      re: new RegExp("(?:\\$\\(|`)\\s*" + BIN + "(?:" + CLEAR_CMDS + "|" + WORDY_CMDS + ")\\b", "i") },
    { id: "CMD-404", cat: "Command Injection", points: 5, view: "cmd", why: "Shell path or network shell device",
      re: /\/dev\/(?:tcp|udp)\/|\/bin\/(?:ba|z|da)?sh\b/i },
    { id: "CMD-405", cat: "Command Injection", points: 5, view: "text", why: "Server-side include directive",
      re: /<!--\s*#\s*(?:exec|include|echo|config|printenv)\b/i },
    { id: "CMD-406", cat: "Command Injection", points: 5, view: "text", why: "Classic ASP web shell code",
      re: /\bserver\.(?:scripttimeout|createobject)\b|\bon\s+error\s+resume\s+next\b/i },

    { id: "TPL-501", cat: "Template Injection", points: 5, view: "text", why: "Template expression that does arithmetic",
      re: /(?:\{\{|[$#@*]\{)\s*['"]?\d+['"]?\s*[*+\-\/]\s*['"]?\d+/ },
    { id: "TPL-502", cat: "Template Injection", points: 5, view: "text", why: "Template expression that reaches into the server",
      re: /(?:\{\{|\{%|[$#@*]\{|<%=?)[^}]{0,120}(?:__\w+__|\b(?:config|request|self|cycler|constructor|getRuntime|forName|ProcessBuilder|system|exec|popen|passthru|print|phpinfo)\b)/i },
    { id: "TPL-503", cat: "Template Injection", points: 5, view: "text", why: "Log4Shell lookup",
      re: /\$\{(?:jndi:|(?:lower|upper|env|sys|date):|::-)/i },

    { id: "NOS-601", cat: "NoSQL Injection", points: 5, view: "text", why: "MongoDB operator used as a key",
      re: /(?:^|[\s"'\[{,.])\$(?:where|ne|eq|gte?|lte?|n?in|regex|n?or|and|not|exists|expr|function)["'\]]*\s*[:=]/i },
    { id: "NOS-602", cat: "NoSQL Injection", points: 5, view: "text", why: "MongoDB shell call",
      re: /\bdb\.\w+\.(?:insert|find|drop|remove|update|delete|aggregate)\w*\s*\(/i },
    { id: "NOS-603", cat: "NoSQL Injection", points: 5, view: "text", why: "JavaScript loop used to stall the database",
      re: /\bdo\s*\{[^}]{0,200}\}\s*while\s*\(|\bwhile\s*\(\s*(?:true|1)\s*\)/i },

    { id: "XML-701", cat: "XML External Entity", points: 5, view: "text", why: "XML entity or external document type",
      re: /<!entity\b|<!doctype\b[^>]{0,200}\b(?:system|public)\s*["']/i },
    { id: "XML-702", cat: "XML External Entity", points: 5, view: "text", why: "XML that loads a remote file",
      re: /\bxsi:(?:noNamespace)?schemaLocation\s*=|<\s*xi:include\b|<\?xml-stylesheet\b/i },

    { id: "HDR-801", cat: "Header Injection", points: 5, view: "text", why: "Line break followed by an HTTP header",
      re: /[\r\n\u560a\u560d]\s*(?:set-cookie\s*:|location\s*:\s*(?:https?:|\/\/)|content-(?:type|length)\s*:|http\/1\.[01]\b)/i },
    { id: "HDR-802", cat: "Header Injection", points: 5, view: "text", why: "Line break followed by a mail command",
      re: /[\r\n]\s*(?:rcpt\s+to\s*:|mail\s+from\s*:|bcc\s*:|[a-z]\d+\s+(?:capability|fetch|login|select|logout)\b)/i },

    { id: "SSRF-901", cat: "Request Forgery", points: 5, view: "scheme", why: "Cloud metadata address or raw network protocol",
      re: /\/\/(?:[^\/@]*@)?(?:169\.254\.169\.254|metadata\.google\.internal|\[?fd00:ec2::254)|\b(?:gopher|dict|ldaps?):\/\//i },
    { id: "SSRF-902", cat: "Request Forgery", points: 3, view: "scheme", why: "Link to the server's own machine",
      re: /https?:\/\/(?:[^\/@]*@)?(?:localhost|127\.\d|0\.0\.0\.0|\[::1?\]|0x7f|2130706433)/i },
    { id: "SSRF-903", cat: "Request Forgery", points: 5, view: "text", why: "Callback domain used by attack tools",
      re: /\b(?:burpcollaborator\.net|oastify\.com|interact\.sh|oast\.(?:me|fun|live|pro|site|online))\b/i },

    { id: "OBJ-951", cat: "Object Injection", points: 5, view: "text", why: "Changes the prototype shared by every object",
      re: /__proto__|\bconstructor\s*(?:\.|\]?\[)\s*["']?prototype/i },
    { id: "OBJ-952", cat: "Object Injection", points: 5, view: "text", why: "Serialised object that can run code when loaded",
      re: /!!(?:python|java|ruby)\b|\bO:\d+:"[\w\\]+":\d+:\{|\brO0AB[\w+\/]/ },

    { id: "LDAP-961", cat: "LDAP Injection", points: 5, view: "text", why: "LDAP filter syntax",
      re: /\(\s*[|&!]\s*\(\s*\w+\s*[~<>]?=|\(\s*objectclass\s*=|\*\s*\)\s*\(\s*\w+\s*=|:\d+(?:\.\d+){3,}:=/i },

    // Only used when the input came from a User-Agent header
    { id: "BOT-981", cat: "Attack Tool", points: 5, view: "text", only: "user-agent", why: "User-Agent of a known attack tool",
      re: /\b(?:sqlmap|nikto|nuclei|nmap|masscan|openvas\w*|nessus|acunetix|wpscan|dirbuster|gobuster|ffuf|fuzz faster|zgrab|havij|w3af|hydra|arachni|whatweb|feroxbuster|wfuzz|nasl)\b/i }
  ];

  const ENTITIES = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&", colon: ":", tab: "\t", newline: "\n", lpar: "(", rpar: ")", sol: "/", nbsp: " " };

  function codePoint(n, fallback) {
    return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback;
  }

  function decodeOnce(s) {
    return s
      // Overlong UTF-8: an illegal long spelling of . / and \ that old servers accept
      .replace(/%c0%ae/gi, ".").replace(/%c0%af/gi, "/").replace(/%c1%9c/gi, "\\")
      .replace(/\\u([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
      // A broken % sequence must not switch decoding off for the rest of the input
      .replace(/(?:%[0-9a-f]{2})+/gi, m => {
        try { return decodeURIComponent(m); }
        catch (e) { return m.replace(/%([0-9a-f]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))); }
      })
      .replace(/%u([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#x([0-9a-f]{1,8});?/gi, (m, h) => codePoint(parseInt(h, 16), m))
      .replace(/&#(\d{1,8});?/g, (m, d) => codePoint(parseInt(d, 10), m))
      .replace(/&([a-z]{2,8});/gi, (m, n) => ENTITIES[n.toLowerCase()] || m);
  }

  function normalise(raw) {
    let text = String(raw);
    const steps = [];
    for (let i = 0; i < MAX_DECODE_PASSES; i++) {
      const next = decodeOnce(text);
      if (next === text) break;
      steps.push(next);
      text = next;
    }
    // A null byte, or a zero-width character inside a word, is only ever there to fool a filter
    const evasion = /\u0000/.test(text) ? "null byte"
      : /\S[\u200b-\u200d\u2060\ufeff]\S/.test(text) ? "zero-width character inside a word" : null;
    // Full-width letters become normal ones. Null and zero-width characters go.
    const folded = text.normalize("NFKC").replace(/[\u0000\u200b-\u200d\u2060\ufeff]/g, "");
    if (folded !== text) steps.push(folded);
    return { text: folded, steps, evasion };
  }

  function views(text) {
    return {
      text,
      sql: text.replace(/\/\*!\d*([\s\S]*?)\*\//g, " $1 ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\s+/g, " "),
      // Browsers ignore tabs and line breaks inside a URL scheme
      scheme: text.replace(/[\u0000-\u001f]+/g, ""),
      path: text.replace(/\\/g, "/"),
      cmd: text.replace(/\$\{?IFS\}?(?:\$\d)?/g, " ").replace(/\$@|['"\\]/g, "")
    };
  }

  /* where: optional name of the place the input came from, such as "user-agent" */
  function analyse(raw, mode, where) {
    const threshold = THRESHOLDS[mode] || THRESHOLDS.balanced;
    const input = String(raw);
    const { text, steps, evasion } = normalise(input.slice(0, MAX_LENGTH));
    const v = views(text);
    const hits = [];
    if (input.length > MAX_LENGTH) {
      hits.push({ id: "REQ-001", cat: "Oversized Input", points: 5, why: "Longer than " + MAX_LENGTH + " characters", match: input.length + " characters" });
    }
    if (evasion) {
      hits.push({ id: "EVA-001", cat: "Filter Evasion", points: 5, why: "Hidden character used to slip past filters: " + evasion, match: evasion });
    }
    for (const r of RULES) {
      if (r.only && r.only !== where) continue;
      const m = r.re.exec(v[r.view]);
      if (m) hits.push({ id: r.id, cat: r.cat, points: r.points, why: r.why, match: m[0].trim().slice(0, 80) });
    }
    const score = hits.reduce((n, h) => n + h.points, 0);
    const byCat = {};
    hits.forEach(h => { byCat[h.cat] = (byCat[h.cat] || 0) + h.points; });
    const category = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a])[0] || null;
    return { raw: input, text, steps, hits, score, threshold, category, blocked: score >= threshold };
  }

  /* Runs a labelled list of samples and counts right and wrong answers. */
  function benchmark(samples, mode) {
    const out = { attacks: 0, caught: 0, benign: 0, falseAlarms: 0, missed: [], wrong: [] };
    samples.forEach(s => {
      const blocked = analyse(s.text, mode, s.where).blocked;
      if (s.attack) { out.attacks++; if (blocked) out.caught++; else out.missed.push(s); }
      else { out.benign++; if (blocked) { out.falseAlarms++; out.wrong.push(s); } }
    });
    return out;
  }

  const api = { RULES, THRESHOLDS, MAX_LENGTH, normalise, analyse, benchmark };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Shatterwall = api;
})(typeof window !== "undefined" ? window : this);
