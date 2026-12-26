/*
 * The 3D shield. WebGL2 with no libraries.
 *
 * Two canvases share one camera: WebGL draws the bank, the shell and the glow,
 * and a 2D canvas on top draws the text that flies in and shatters.
 * Without WebGL2 the 2D canvas draws a plain outline and the game still works.
 */
(function () {
  "use strict";
  const TAU = Math.PI * 2, CAMERA = 4, MAX_WAVES = 10;
  const ICE = [150, 220, 242], HOT = [255, 80, 98], GOLD = [246, 186, 78], PALE = [214, 224, 232];
  const rgba = (c, a) => "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")";
  const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

  // ---------- Geometry (y points down, like the screen) ----------

  /* A sphere of six-sided cells. Each corner of a triangle belongs to the cell around it. */
  function shellMesh(detail) {
    const t = (1 + Math.sqrt(5)) / 2;
    const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(i => i.map(n => v[n]));
    const mid = (...p) => unit([0, 1, 2].map(i => p.reduce((s, q) => s + q[i], 0)));
    while (detail--) faces = faces.flatMap(([a, b, c]) => { const x = mid(a, b), y = mid(b, c), z = mid(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; });
    const out = [], ids = new Map();
    faces.forEach(f => {
      const centre = mid(...f);
      f.forEach((cell, i) => {
        const key = cell.map(n => n.toFixed(4)).join();
        if (!ids.has(key)) ids.set(key, Math.random());
        const r = ids.get(key), e1 = mid(cell, f[(i + 1) % 3]), e2 = mid(cell, f[(i + 2) % 3]);
        // position, cell centre, distance from the cell edge, random number for the cell
        [[cell, 1], [e1, 0], [centre, 0], [cell, 1], [centre, 0], [e2, 0]].forEach(([p, d]) => out.push(...p, ...cell, d, r));
      });
    });
    return new Float32Array(out);
  }

  const STONE = 0, BRASS = 1, LIGHT = 2;
  function bankMesh() {
    const out = [];
    const put = (p, n, m, ao) => out.push(p[0], -p[1], p[2], n[0], -n[1], n[2], m, ao);
    const quad = (a, b, c, d, n, m, ao, ao2) => { put(a, n, m, ao); put(b, n, m, ao); put(c, n, m, ao2); put(a, n, m, ao); put(c, n, m, ao2); put(d, n, m, ao2); };
    const box = (x, y, z, w, h, d, m = STONE, low = 1, high = 1) => {
      const a = x - w / 2, b = x + w / 2, e = y - h / 2, f = y + h / 2, g = z - d / 2, k = z + d / 2;
      quad([a, e, g], [b, e, g], [b, f, g], [a, f, g], [0, 0, -1], m, low, high); quad([b, e, k], [a, e, k], [a, f, k], [b, f, k], [0, 0, 1], m, low, high);
      quad([a, e, k], [a, e, g], [a, f, g], [a, f, k], [-1, 0, 0], m, low, high); quad([b, e, g], [b, e, k], [b, f, k], [b, f, g], [1, 0, 0], m, low, high);
      quad([a, f, g], [b, f, g], [b, f, k], [a, f, k], [0, 1, 0], m, high, high); quad([a, e, g], [b, e, g], [b, e, k], [a, e, k], [0, -1, 0], m, low * .5, low * .5);
    };
    const drum = (x, z, y0, y1, r0, r1, sides, m = STONE, flutes = 0) => {
      const at = (a, r) => { const q = r * (1 - (flutes ? .07 * (.5 + .5 * Math.cos(a * flutes)) : 0)); return [Math.cos(a) * q, Math.sin(a) * q]; };
      for (let i = 0; i < sides; i++) {
        const a = i / sides * TAU, b = (i + 1) / sides * TAU, p = at(a, r0), q = at(b, r0), s = at(a, r1), t = at(b, r1), c = (a + b) / 2;
        const lean = flutes ? Math.sin(c * flutes) * .45 : 0, n = unit([Math.cos(c + lean), 0, Math.sin(c + lean)]);
        quad([x + p[0], y0, z + p[1]], [x + q[0], y0, z + q[1]], [x + t[0], y1, z + t[1]], [x + s[0], y1, z + s[1]], n, m, 1, flutes ? .55 : 1);
        put([x, y1, z], [0, 1, 0], m, 1); put([x + s[0], y1, z + s[1]], [0, 1, 0], m, 1); put([x + t[0], y1, z + t[1]], [0, 1, 0], m, 1);
      }
    };

    drum(0, 0, -.545, -.5, .76, .74, 72, STONE);
    drum(0, 0, -.5, -.492, .705, .7, 72, BRASS);
    [[1.06, .76], [.99, .69], [.92, .62]].forEach(([w, d], i) => box(0, -.47 + i * .045, 0, w, .045, d));
    const floor = -.3575, top = .1;
    box(0, (floor + top) / 2, .03, .62, top - floor, .32, STONE, .5, .3);
    box(0, floor + .15, -.133, .15, .3, .012, BRASS); box(0, floor + .143, -.141, .115, .272, .006, LIGHT);
    [-.21, .21].forEach(x => box(x, floor + .2, -.133, .07, .15, .01, LIGHT));
    const spots = [];
    for (let i = 0; i < 6; i++) spots.push([-.385 + i * .154, -.255], [-.385 + i * .154, .255]);
    [-.385, .385].forEach(x => [-.085, .085].forEach(z => spots.push([x, z])));
    spots.forEach(([x, z]) => {
      box(x, floor + .011, z, .092, .022, .092);
      drum(x, z, floor + .022, top - .028, .037, .031, 40, STONE, 10);
      box(x, top - .021, z, .078, .014, .078, STONE, .8, .8); box(x, top - .007, z, .092, .014, .092, STONE, .7, .7);
    });
    box(0, top + .032, 0, .89, .064, .63); box(0, top + .07, 0, .87, .012, .61, BRASS); box(0, top + .087, 0, .96, .022, .69);
    // Roof
    const y = top + .098, peak = y + .185, w = .48, z = .345, slope = unit([.185, .48, 0]);
    [[-z, -1], [z, 1]].forEach(([d, s]) => { [[-w, y, d], [w, y, d], [0, peak, d]].forEach(p => put(p, [0, 0, s], STONE, 1)); });
    [-1, 1].forEach(s => quad([s * w, y, -z], [s * w, y, z], [0, peak, z], [0, peak, -z], [slope[0] * s, slope[1], 0], STONE, 1, 1));
    // Coin on the front of the roof
    for (let i = 0; i < 40; i++) {
      const a = i / 40 * TAU, b = (i + 1) / 40 * TAU, r = .052, cy = y + .068, e = -z - .014, p = [Math.cos(a) * r, cy + Math.sin(a) * r], q = [Math.cos(b) * r, cy + Math.sin(b) * r];
      [[0, cy, e], [...p, e], [...q, e]].forEach(v => put(v, [0, 0, -1], BRASS, 1));
      quad([...p, e], [...q, e], [...q, -z], [...p, -z], [Math.cos(a), Math.sin(a), 0], BRASS, 1, 1);
    }
    return new Float32Array(out);
  }

  // ---------- Shaders ----------

  const VIEW = `
    uniform vec4 uView; // centre x, centre y, radius x, radius y (all in clip units)
    uniform mat3 uTurn;
    vec4 place(vec3 p) {
      float w = (${CAMERA.toFixed(1)} + p.z) / ${CAMERA.toFixed(1)};
      return vec4(uView.x * w + p.x * uView.z, uView.y * w - p.y * uView.w, 1.1818 * w - .5455, w);
    }`;
  const HEAD = "#version 300 es\nprecision highp float;\n";
  const FULL = HEAD + "out vec2 uv; void main(){ uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }";

  const SHADERS = {
    back: [FULL, HEAD + `in vec2 uv; out vec4 o; uniform vec4 uView; uniform vec3 uHalo; uniform float uPower;
      void main() {
        vec2 p = (uv * 2. - 1. - uView.xy) / uView.zw; float d = length(p);
        vec3 c = mix(vec3(.024, .031, .042), vec3(.012, .015, .021), smoothstep(.5, 3.2, d));
        c += uHalo * uPower * (.16 * exp(-d * d * .9) + .05 * exp(-d * .9));
        o = vec4(c, 1.);
      }`],
    bank: [HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in vec2 aMat;` + VIEW + `
      uniform float uShake; out vec3 vPos, vLocal, vNormal; flat out float vKind; out float vAo;
      void main() { vLocal = aPos; vec3 p = uTurn * (aPos + vec3(uShake, 0., 0.)); vPos = p; vNormal = uTurn * aNormal; vKind = aMat.x; vAo = aMat.y; gl_Position = place(p); }`,
      HEAD + `in vec3 vPos, vLocal, vNormal; flat in float vKind; in float vAo; out vec4 o;
      uniform float uHurt, uGlow, uShield; uniform mat3 uTurn;
      void main() {
        vec3 n = normalize(vNormal), v = normalize(vec3(0., 0., -${CAMERA.toFixed(1)}) - vPos);
        if (dot(n, v) < 0.) n = -n;
        vec3 key = normalize(vec3(-.55, -.75, -.6)), base = vKind < .5 ? vec3(.62, .64, .66) : vec3(.62, .4, .14);
        float d = max(dot(n, key), 0.), up = .5 - .5 * n.y, fres = pow(1. - max(dot(n, v), 0.), 3.);
        vec3 h = normalize(key + v);
        float spec = pow(max(dot(n, h), 0.), vKind < .5 ? 24. : 60.) * (vKind < .5 ? .12 : .9);
        // Warm light from the doorway, between the columns
        vec3 lamp = uTurn * vec3(0., .12, -.19) - vPos; float far = dot(lamp, lamp);
        vec3 warm = vec3(1., .6, .22) * max(dot(n, normalize(lamp)), 0.) * .03 / (far + .045);
        vec3 c = base * (vec3(1., .98, .95) * d + mix(vec3(.05, .045, .05), vec3(.13, .17, .21), up) + warm) + spec;
        c += vec3(.36, .72, .86) * fres * (.12 + .42 * uShield);
        c *= mix(.35, 1., vAo);
        if (vKind > 1.5) c = vec3(1., .74, .36) * (1.15 + uGlow * .8);
        c = mix(c, vec3(1., .16, .2) * (.25 + dot(c, vec3(.4))), clamp(uHurt, 0., 1.) * .85);
        o = vec4(c, 1.);
      }`],
    shell: [HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aCell; layout(location=2) in vec2 aEdge;` + VIEW + `
      uniform float uGone, uSize; out vec3 vPos, vNormal; flat out vec3 vCell; flat out float vRand; out float vEdge;
      void main() {
        float g = uGone * uGone;
        vec3 p = mix(aPos, aCell, uGone * .55) * uSize + aCell * g * (1.2 + aEdge.y * 4.5) + vec3(0., g * aEdge.y * 1.4, 0.);
        p = uTurn * p; vPos = p; vNormal = uTurn * aPos; vCell = uTurn * aCell; vRand = aEdge.y; vEdge = aEdge.x;
        gl_Position = place(p);
      }`,
      HEAD + `in vec3 vPos, vNormal; flat in vec3 vCell; flat in float vRand; in float vEdge; out vec4 o;
      uniform float uAlpha, uTime, uStrict; uniform vec4 uWave[${MAX_WAVES}]; uniform vec4 uTint[${MAX_WAVES}];
      void main() {
        vec3 n = normalize(vNormal), v = normalize(vec3(0., 0., -${CAMERA.toFixed(1)}) - vPos);
        float face = dot(n, v), rim = pow(1. - abs(face), 2.6), front = face > 0. ? 1. : .45;
        float px = fwidth(vEdge), line = 1. - smoothstep(px * .6, px * 1.8 + .012, vEdge);
        float idle = pow(.5 + .5 * sin(uTime * .9 + vRand * 40.), 12.);
        vec3 ice = mix(vec3(.42, .8, .94), vec3(.8, .92, 1.), uStrict * .7);
        vec3 c = ice * (rim * .5 + line * (.055 + rim * .55 + uStrict * .05) + idle * .035) * front;
        for (int i = 0; i < ${MAX_WAVES}; i++) {
          float t = uWave[i].w; if (t >= 1.) continue;
          float a = acos(clamp(dot(normalize(vCell), uWave[i].xyz), -1., 1.)), fade = 1. - t;
          float ring = exp(-pow((a - t * 1.7) / .13, 2.)) * fade * fade, core = exp(-a * a * 26.) * pow(fade, 3.);
          c += uTint[i].rgb * uTint[i].a * (ring * (.22 + line * .9 + vRand * .25) + core * (.8 + line)) * front;
        }
        o = vec4(c * uAlpha, 1.);
      }`],
    bright: [FULL, HEAD + "in vec2 uv; out vec4 o; uniform sampler2D uA; void main(){ vec3 c = texture(uA, uv).rgb; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(.42, .95, l), 1.); }"],
    blur: [FULL, HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uA; uniform vec2 uStep;
      void main(){ vec3 c = texture(uA, uv).rgb * .227; 
        c += (texture(uA, uv + uStep * 1.385).rgb + texture(uA, uv - uStep * 1.385).rgb) * .3162;
        c += (texture(uA, uv + uStep * 3.231).rgb + texture(uA, uv - uStep * 3.231).rgb) * .0703; o = vec4(c, 1.); }`],
    mix: [FULL, HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uA, uB, uC;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ vec3 c = texture(uA, uv).rgb + texture(uB, uv).rgb * .5 + texture(uC, uv).rgb * .75; o = vec4(c + (hash(gl_FragCoord.xy) - .5) / 170., 1.); }`]
  };

  /* Sets up WebGL2 and returns { size, render }, or null when it is not available. */
  function createGL(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl) return null;
    const prog = {};
    for (const [name, sources] of Object.entries(SHADERS)) {
      const p = gl.createProgram();
      sources.forEach((src, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(name, gl.getShaderInfoLog(s)); gl.attachShader(p, s); });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a.replace("[0]", "")] = gl.getUniformLocation(p, a); }
      prog[name] = { p, u };
    }
    const mesh = data => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      [[3, 0], [3, 12], [2, 24]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at); });
      return { vao, count: data.length / 8 };
    };
    const shell = mesh(shellMesh(3)), fine = mesh(shellMesh(2)), bank = mesh(bankMesh()), blank = gl.createVertexArray();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    let W = 0, H = 0, targets = [];

    function target(w, h, ms) {
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      const t = { f, w, h, free: [] };
      if (ms) {
        [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([format, slot]) => {
          const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, r); t.free.push(() => gl.deleteRenderbuffer(r));
        });
      } else {
        t.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
        t.free.push(() => gl.deleteTexture(t.tex));
      }
      t.free.push(() => gl.deleteFramebuffer(f));
      return t;
    }
    function pass(name, to, textures, set) {
      const { p, u } = prog[name];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : W, to ? to.h : H);
      gl.useProgram(p); gl.bindVertexArray(blank);
      textures.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(u["u" + "ABC"[i]], i); });
      if (set) set(u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    return {
      size(w, h) {
        W = canvas.width = Math.max(1, Math.round(w)); H = canvas.height = Math.max(1, Math.round(h));
        targets.forEach(t => t.free.forEach(f => f()));
        const q = [Math.ceil(W / 4), Math.ceil(H / 4)], s = [Math.ceil(W / 14), Math.ceil(H / 14)];
        targets = [target(W, H, true), target(W, H), target(...q), target(...q), target(...s), target(...s)];
      },
      render(s) {
        if (gl.isContextLost()) return;
        const [scene, flat, a, b, c, d] = targets, view = [s.x / s.w * 2 - 1, 1 - s.y / s.h * 2, s.r * 2 / s.w, s.r * 2 / s.h];
        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
        pass("back", scene, [], u => { gl.uniform4fv(u.uView, view); gl.uniform3fv(u.uHalo, s.halo); gl.uniform1f(u.uPower, s.power); });
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        let { p, u } = prog.bank;
        gl.useProgram(p); gl.uniform4fv(u.uView, view); gl.uniformMatrix3fv(u.uTurn, false, s.bankTurn);
        gl.uniform1f(u.uHurt, s.hurt); gl.uniform1f(u.uGlow, s.glow); gl.uniform1f(u.uShield, s.shield); gl.uniform1f(u.uShake, s.shake);
        gl.bindVertexArray(bank.vao); gl.drawArrays(gl.TRIANGLES, 0, bank.count);
        // The shell only adds light, so its triangles need no sorting
        gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        ({ p, u } = prog.shell);
        gl.useProgram(p); gl.uniform4fv(u.uView, view); gl.uniform1f(u.uTime, s.time); gl.uniform1f(u.uGone, 1 - s.shield); gl.uniform1f(u.uStrict, s.strict);
        gl.uniform4fv(u.uWave, s.waves); gl.uniform4fv(u.uTint, s.tints);
        const draw = (m, size, turn, alpha) => { if (alpha < .01) return; gl.uniform1f(u.uSize, size); gl.uniform1f(u.uAlpha, alpha); gl.uniformMatrix3fv(u.uTurn, false, turn); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count); };
        draw(shell, 1, s.shellTurn, s.shield);
        draw(fine, 1.13, s.outerTurn, s.strict * s.shield * .55);
        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat.f);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        const soften = (from, x, y) => {
          pass("blur", x, [from], v => gl.uniform2f(v.uStep, 1 / x.w, 0)); pass("blur", y, [x], v => gl.uniform2f(v.uStep, 0, 1 / x.h));
          pass("blur", x, [y], v => gl.uniform2f(v.uStep, 1.6 / x.w, 0)); pass("blur", y, [x], v => gl.uniform2f(v.uStep, 0, 1.6 / x.h));
        };
        pass("bright", b, [flat]); soften(b, a, b); soften(b, c, d);
        pass("mix", null, [flat, b, d]);
      }
    };
  }

  // Column-major 3x3 matrix: turn around the y axis, then tilt around the x axis
  function turn(ry, rx) {
    const c = Math.cos(ry), s = Math.sin(ry), d = Math.cos(rx), e = Math.sin(rx);
    return [c, s * e, -s * d, 0, d, e, s, -c * e, c * d];
  }

  // ---------- Scene ----------

  window.ShatterwallScene = function (glCanvas, textCanvas) {
    const cx = textCanvas.getContext("2d");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let gl = createGL(glCanvas);
    let W = 0, H = 0, side = 0, X = 0, Y = 0, R = 0, time = 0, last = 0, shield = 1, target = 1, strict = 0, wantStrict = 0, hurt = 0, glow = 0;
    let shots = [], bits = [], waves = [], notes = [], look = [0, 0], aim = [0, 0], visible = true, looping = false, quality = 1, slow = 0;

    function resize() {
      const d = Math.min(2, window.devicePixelRatio || 1);
      W = textCanvas.clientWidth; H = textCanvas.clientHeight;
      if (!W || !H) return;
      textCanvas.width = Math.round(W * d); textCanvas.height = Math.round(H * d);
      cx.setTransform(d, 0, 0, d, 0, 0);
      if (gl) gl.size(W * Math.min(d, 1.75) * quality, H * Math.min(d, 1.75) * quality);
      const wide = W > 1000;
      side = wide ? 480 : 0;
      X = side + (W - side) * .5;
      Y = wide ? H * .45 : H * .5;
      R = Math.min((W - side) * (wide ? .33 : .36), H * (wide ? .3 : .33));
      draw();
    }
    const project = v => { const s = CAMERA / (CAMERA + v[2]); return [X + v[0] * s * R, Y + v[1] * s * R, s]; };

    function shotPos(s) {
      const k = s.t < 1 ? 3.3 - 2.3 * Math.pow(s.t, 1.6) : Math.max(0, 1 - (s.t - 1) * 2.4);
      return s.dir.map(v => v * k);
    }
    function drawShots() {
      shots.forEach(s => {
        const v = shotPos(s), p = project(v), size = (s.mine ? 18 : 13.5) * p[2] * (s.t > 1 ? Math.max(.3, 1 - (s.t - 1) * 1.5) : 1);
        const col = s.attack ? HOT : PALE, a = Math.min(1, s.t * 4) * (s.attack || s.mine ? 1 : .55) * (side ? Math.max(0, Math.min(1, (p[1] - 60) / 40)) : 1);
        const q = project(v.map((n, i) => n + s.dir[i] * (s.mine ? .9 : .6)));
        const g = cx.createLinearGradient(p[0], p[1], q[0], q[1]);
        g.addColorStop(0, rgba(col, a * .8)); g.addColorStop(1, rgba(col, 0));
        cx.beginPath(); cx.moveTo(p[0], p[1]); cx.lineTo(q[0], q[1]); cx.strokeStyle = g; cx.lineWidth = s.attack ? 2.5 : 1.25; cx.stroke();
        cx.font = "500 " + size.toFixed(1) + "px SiteMono, monospace";
        const w = cx.measureText(s.text).width;
        cx.beginPath(); cx.roundRect(p[0] - w / 2 - 8, p[1] - size * .9, w + 16, size * 1.8, 4);
        cx.fillStyle = "rgba(8,11,15," + (.86 * a).toFixed(2) + ")"; cx.fill(); cx.strokeStyle = rgba(col, a * .45); cx.lineWidth = 1; cx.stroke();
        cx.fillStyle = rgba(col, a); cx.fillText(s.text, p[0], p[1]);
        s.size = size; s.w = w;
      });
    }
    /* The rule that caught a request, written next to the point it hit */
    function drawNotes() {
      cx.textAlign = "left";
      notes.forEach(n => {
        const p = project(n.dir), q = project(n.dir.map(v => v * 1.3)), a = Math.min(1, (1 - n.t) * 2.5) * Math.min(1, n.t * 14), left = q[0] < X;
        cx.font = "500 13px SiteMono, monospace";
        const w = Math.max(...n.ids.map(id => cx.measureText(id).width)), x = Math.max(side + 8, Math.min(W - w - 8, left ? q[0] - w - 8 : q[0] + 8)), y = Math.max(side ? 96 : 24, q[1]);
        cx.beginPath(); cx.moveTo(p[0], p[1]); cx.lineTo(left ? x + w + 6 : x - 6, y); cx.strokeStyle = rgba(ICE, a * .7); cx.lineWidth = 1; cx.stroke();
        cx.beginPath(); cx.arc(p[0], p[1], 2.5, 0, TAU); cx.fillStyle = rgba([255, 255, 255], a); cx.fill();
        n.ids.forEach((id, i) => cx.fillText(id, x, y + (i - (n.ids.length - 1) / 2) * 17));
      });
      cx.textAlign = "center";
    }
    function drawBits() {
      bits.forEach(b => {
        cx.fillStyle = rgba(b.col, 1 - b.t / b.life);
        if (!b.c) { cx.fillRect(b.x, b.y, b.size, b.size); return; }
        cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.font = "500 " + b.size.toFixed(1) + "px SiteMono, monospace"; cx.fillText(b.c, 0, 0); cx.restore();
      });
    }
    /* Used only when WebGL2 is missing */
    function drawPlain() {
      const col = hurt > .1 ? HOT : GOLD;
      cx.beginPath(); cx.arc(X, Y, R, 0, TAU); cx.strokeStyle = rgba(ICE, .8 * shield); cx.lineWidth = 2 + strict * 4; cx.stroke();
      cx.beginPath(); cx.moveTo(X - R * .5, Y - R * .2); cx.lineTo(X, Y - R * .45); cx.lineTo(X + R * .5, Y - R * .2); cx.closePath();
      for (let i = 0; i < 5; i++) cx.rect(X - R * .42 + i * R * .19, Y - R * .14, R * .08, R * .42);
      cx.rect(X - R * .5, Y + R * .33, R, R * .08); cx.fillStyle = rgba(col, .9); cx.fill();
    }

    function shatter(s, col, power) {
      const p = project(s.dir), n = Math.hypot(s.dir[0], s.dir[1]) || 1, chars = Array.from(s.text), step = (s.w || 80) / chars.length;
      const fling = (c, x, size, life) => {
        const sp = (60 + Math.random() * 260) * power;
        bits.push({ c, x, y: p[1], vx: s.dir[0] / n * sp + (Math.random() - .5) * 200, vy: s.dir[1] / n * sp + (Math.random() - .5) * 200 - 40, a: 0, va: (Math.random() - .5) * 11, t: 0, life, size, col });
      };
      chars.forEach((c, i) => { if (c !== " ") fling(c, p[0] + (i - chars.length / 2) * step, s.size || 14, .8 + Math.random() * .4); });
      for (let i = 0; i < 14; i++) fling("", p[0], 1 + Math.random() * 1.8, .4 + Math.random() * .5);
      if (bits.length > 500) bits.splice(0, bits.length - 500);
    }
    function wave(dir, col, power) {
      waves.push({ dir, t: 0, col, power });
      if (waves.length > MAX_WAVES) waves.shift();
    }
    function land(s) {
      if (s.stop) {
        wave(s.dir, s.attack ? ICE : GOLD, s.mine ? 1.5 : 1);
        shatter(s, s.attack ? HOT : GOLD, 1);
        if (s.rules.length) { notes.push({ dir: s.dir, ids: s.rules.slice(0, 3), t: 0 }); if (notes.length > 5) notes.shift(); }
      } else if (shield > .5) wave(s.dir, s.attack ? HOT : PALE, s.attack ? 1.3 : .25);
      if (s.onLand) s.onLand();
    }

    function step(dt) {
      time += dt;
      shield = ease(shield, target, target ? 5 : 2.6, dt); strict = ease(strict, wantStrict, 5, dt);
      look = look.map((v, i) => ease(v, aim[i], 4, dt));
      hurt = Math.max(0, hurt - dt * .8); glow = Math.max(0, glow - dt * 2);
      waves = waves.filter(w => (w.t += dt * .85) < 1);
      notes = notes.filter(n => (n.t += dt * .7) < 1);
      shots = shots.filter(s => {
        const was = s.t;
        s.t += dt * s.speed;
        if (was < 1 && s.t >= 1) { land(s); if (s.stop) return false; }
        if (s.t < 1.36) return true;
        if (s.attack) { hurt = s.mine ? 1.5 : 1; s.dir = s.dir.map(v => v * .3); shatter(s, HOT, 1.2); } else glow = 1;
        return false;
      });
      bits = bits.filter(b => { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 160 * dt; b.vx *= 1 - dt; b.a += b.va * dt; return b.t < b.life; });
    }

    function draw() {
      if (!W) return;
      if (gl) {
        const waveData = new Float32Array(MAX_WAVES * 4), tints = new Float32Array(MAX_WAVES * 4);
        for (let i = 0; i < MAX_WAVES; i++) {
          const w = waves[i];
          waveData.set(w ? [...w.dir, w.t] : [0, 0, 1, 1], i * 4);
          if (w) tints.set([...w.col.map(v => v / 255), w.power], i * 4);
        }
        const bad = Math.min(1, hurt), ry = time * .1 + look[0] * .5, rx = .2 + look[1] * .3;
        gl.render({
          w: W, h: H, x: X, y: Y, r: R, time, shield, strict, hurt, glow, waves: waveData, tints,
          shake: hurt > .3 && !calm ? (Math.random() - .5) * hurt * .05 : 0,
          halo: [.32 + bad * .7, .62 - bad * .45, .78 - bad * .55].map((v, i) => v * shield + [.55, .32, .12][i] * (1 - shield) * (1 - bad) + [.8, .12, .16][i] * (1 - shield) * bad), power: 1 + bad * .8,
          bankTurn: turn(Math.sin(time * .3) * .45 + look[0] * .5, .17 - look[1] * .2), shellTurn: turn(ry, rx), outerTurn: turn(-ry * 1.4, rx)
        });
      }
      cx.clearRect(0, 0, W, H); cx.textAlign = "center"; cx.textBaseline = "middle";
      if (!gl) drawPlain();
      drawShots(); drawBits(); drawNotes();
    }

    function frame(now) {
      if (!visible) { looping = false; return; }
      const ms = now - last; last = now;
      step(Math.max(0, Math.min(.05, ms / 1000))); draw();
      // Slow computers get fewer pixels instead of a choppy picture
      slow = ms > 24 && ms < 250 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 50 && quality > .5 && gl) { quality -= .25; slow = 0; resize(); }
      requestAnimationFrame(frame);
    }
    function wake() {
      if (looping || calm || !visible) return;
      looping = true; last = performance.now(); requestAnimationFrame(frame);
    }

    glCanvas.addEventListener("webglcontextlost", e => { e.preventDefault(); gl = null; draw(); });
    glCanvas.addEventListener("webglcontextrestored", () => { gl = createGL(glCanvas); resize(); });
    new ResizeObserver(resize).observe(textCanvas);
    if (!calm) addEventListener("pointermove", e => { if (e.pointerType === "mouse") aim = [e.clientX / innerWidth - .5, e.clientY / innerHeight - .5]; });
    new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; wake(); }).observe(textCanvas);
    document.fonts.load("500 14px SiteMono").then(() => draw(), () => {});
    resize(); wake();

    return {
      calm,
      isVisible: () => visible,
      /* Shows one request. onLand runs when it reaches the shield. */
      fire(o) {
        if (calm || !visible) { if (o.onLand) o.onLand(); return; }
        // Your own requests come from the console on the left. The rest come from both sides,
        // clear of the menu above and the panel below.
        const tilt = -.2 + Math.random() * .9, from = Math.random() < .5 ? -tilt : Math.PI + tilt;
        const a = o.mine ? Math.PI + (Math.random() - .5) * .4 : from, z = o.mine ? -.45 : -.75 + Math.random();
        const flat = Math.sqrt(1 - z * z), text = o.text.replace(/\s+/g, " ");
        shots.push({ mine: o.mine, attack: o.attack, stop: o.stop, rules: o.rules || [], onLand: o.onLand, dir: [Math.cos(a) * flat, Math.sin(a) * flat, z], t: 0, speed: o.fast ? 1.25 : o.mine ? 1.1 : .75, text: text.length > 26 ? text.slice(0, 25) + "\u2026" : text });
        if (shots.length > 60) shots.shift();
        wake();
      },
      setShield(on, isStrict) {
        target = on ? 1 : 0; wantStrict = isStrict ? 1 : 0;
        if (calm) { shield = target; strict = wantStrict; draw(); } else wake();
      }
    };
  };
})();
