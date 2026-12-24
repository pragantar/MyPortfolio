/* Moves the dots between the shapes in shapes.js as the page scrolls. */
(function () {
  'use strict';
  const S = window.SHAPES, N = S.N, clamp = S.clamp, $ = q => document.querySelector(q);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = $('#dots'), mask = $('.mask'), maskPath = $('.mask path');

  const stages = [
    { el: $('#s-hero'), make: S.mountain },
    { el: $('#s-face'), make: S.face },
    { el: $('#s-lock'), make: S.education },
    { el: $('#s-firms'), make: S.firms },
    { el: $('#s-rs'), make: S.rupee },
    { el: $('#s-path'), make: S.timeline },
    { el: $('#s-door'), make: S.door }
  ];
  const LOCK = stages[2];

  /* ---------- lock chart controls ---------- */
  const E = window.ECON, sel = $('#eco'), bEdu = $('#by-edu'), bEco = $('#by-eco');
  let pick = E.findIndex(e => e[0] === 'Nepal'), mode = 'edu', hl = 0;
  E.map((e, i) => [e[0], i]).sort((a, b) => a[0].localeCompare(b[0])).forEach(([name, i]) => sel.add(new Option(name, i)));

  function choose(i) {
    pick = i; sel.value = i;
    const e = E[i];
    $('#eco-rate').textContent = Math.round(e[2]) + '% lock their phone.';
    $('#eco-text').textContent = `${Math.round(e[3])}% of those with primary education or less, ${Math.round(e[4])}% of those with secondary or more. ${e[1].toLocaleString('en')} people asked.`;
    wake();
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    bEdu.setAttribute('aria-pressed', m === 'edu'); bEco.setAttribute('aria-pressed', m === 'eco');
    $('#edu-labels').hidden = m !== 'edu'; $('#eco-readout').hidden = m !== 'eco';
    $('#lock-note').textContent = m === 'edu'
      ? 'One dot per phone owner asked. Block widths follow the number of people; shares are survey-weighted.'
      : 'Each column is one of 74 economies, from the lowest share to the highest. Pick one from the list or point at it. Shares are survey-weighted.';
    LOCK.make = m === 'edu' ? S.education : S.countries;
    measure(); rebuild(LOCK, true);
  }
  bEdu.onclick = () => setMode('edu');
  bEco.onclick = () => setMode('eco');
  sel.onchange = () => choose(+sel.value);
  function point(ev) {
    if (mode !== 'eco' || !LOCK.data || !LOCK.data.spans) return;
    const r = LOCK.el.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width;
    const i = LOCK.data.spans.findIndex(s => x <= s[1] + .001);
    if (i >= 0 && i !== pick) choose(i);
  }
  LOCK.el.addEventListener('pointermove', point);
  LOCK.el.addEventListener('pointerdown', point);

  /* ---------- WebGL ---------- */
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true });
  let U, rnd;
  const VS = `
    attribute vec4 a, b; attribute vec2 r;
    uniform vec4 A, B; uniform vec2 res; uniform float t, dpr, time, live, hs; uniform vec3 m; uniform vec2 h;
    uniform vec3 z0, z1, z2; uniform vec4 q[24];
    varying vec4 c; varying float s;
    float in_(vec3 z, float y) { return step(z.x, y) * step(y, z.y); }
    void main() {
      float k = clamp((t - r.x * .42) / .58, 0., 1.); k = k * k * (3. - 2. * k);
      vec2 pa = A.xy + a.xy * A.zw, pb = B.xy + b.xy * B.zw, p = mix(pa, pb, k);
      float mid = sin(k * 3.14159);
      p += mid * vec2(sin(r.y * 40. + p.y * .006), cos(r.x * 40. + p.x * .005)) * (18. + 60. * r.y);
      p += live * vec2(sin(time * .9 + r.x * 60.), cos(time * .8 + r.y * 60.)) * .45;
      vec2 d = p - m.xy; float l = length(d);
      p += d / max(l, 1.) * m.z * exp(-l * l / 5200.) * 34. * (.5 + r.y);
      float acc = mix(a.w, b.w, k);
      float red = in_(z0, p.y) + in_(z2, p.y), dark = in_(z1, p.y);
      vec3 ink = vec3(.129, .043, .051), ver = vec3(.812, .165, .110);
      vec3 on = mix(ink, vec3(1.), clamp(red + dark, 0., 1.));
      vec3 ac = mix(ver, ink, red);
      float al = 1. - hs * (1. - step(h.x, b.x) * step(b.x, h.y)) * .72 * k;
      // Travelling dots fade out where there are words to read.
      float hush = 0.;
      for (int i = 0; i < 24; i++) {
        vec2 o = max(q[i].xy - p, p - q[i].zw);
        hush = max(hush, 1. - smoothstep(-4., 22., max(o.x, o.y)));
      }
      al *= 1. - .94 * hush * smoothstep(0., .12, mid);
      c = vec4(mix(on, ac, acc), al * (1. - .35 * mid));
      s = mix(a.z, b.z, k) * dpr;
      gl_PointSize = s + 1.;
      gl_Position = vec4(p.x / res.x * 2. - 1., 1. - p.y / res.y * 2., 0., 1.);
    }`;
  const FS = `
    precision mediump float; varying vec4 c; varying float s;
    void main() {
      float d = length(gl_PointCoord - .5) * (s + 1.);
      float a = clamp(s * .5 - d + .5, 0., 1.) * c.a;
      gl_FragColor = vec4(c.rgb * a, a);
    }`;

  function setup() {
    const pr = gl.createProgram();
    for (const [ty, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(ty); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr, sh);
    }
    ['a', 'b', 'r'].forEach((n, i) => gl.bindAttribLocation(pr, i, n));
    gl.linkProgram(pr); gl.useProgram(pr);
    U = {}; ['A', 'B', 'res', 't', 'dpr', 'time', 'live', 'm', 'h', 'hs', 'z0', 'z1', 'z2', 'q'].forEach(n => U[n] = gl.getUniformLocation(pr, n));
    const g = S.rng(91), R = new Float32Array(N * 2); for (let i = 0; i < R.length; i++) R[i] = g();
    rnd = upload(R);
    [0, 1, 2].forEach(i => gl.enableVertexAttribArray(i));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  function upload(d) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return b; }

  /* ---------- layout ---------- */
  const words = [...document.querySelectorAll('.hero p, .in h2, .in h3, .in p, .in dt, .in dd, .in .seg, .in li, .cols div, .readout select')], quiet = new Float32Array(96);
  let boxes = [], vw = 0, vh = 0, pad = 0, dpr = 1, zones = [], ready = false;
  const grounds = [...document.querySelectorAll('[data-ground]')];
  const page = el => { const r = el.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height]; };

  function measure() {
    const w = document.documentElement.clientWidth, h = innerHeight;
    const d = Math.min(devicePixelRatio || 1, 2);
    if (gl && (w !== vw || Math.abs(h - vh) > 120 || h > vh || d !== dpr)) {
      vw = w; vh = h; dpr = d; pad = Math.round(h * .22);
      canvas.width = Math.round(w * d); canvas.height = Math.round((h + pad * 2) * d);
      canvas.style.width = w + 'px'; canvas.style.height = (h + pad * 2) + 'px';
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    zones = grounds.map(page);
    boxes = words.map(el => {
      const r = document.createRange(); r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return [b.left + scrollX, b.top + scrollY, b.right + scrollX, b.bottom + scrollY];
    }).filter(b => b[2] > b[0]);
    for (const s of stages) { s.rect = page(s.el); s.sect = page(s.el.closest('section, footer, header'))[1] + vh * .04; }
    wake();
  }
  function rebuild(s, animate) {
    const [, , w, h] = s.rect || page(s.el);
    s.w = w; s.h = h; s.data = s.make(w, h, s.el);
    if (s === stages[0]) {
      const t = s.data.top, n = t.length;
      let d = 'M0 1'; for (let i = 0; i < n; i += 3) d += `L${(i / n).toFixed(4)} ${(t[i] + .004).toFixed(4)}`;
      maskPath.setAttribute('d', d + `L1 ${t[n - 1].toFixed(4)}L1 1Z`);
    }
    if (!gl) return flat(s);
    const old = s.buf; s.buf = upload(s.data);
    if (s.from) { gl.deleteBuffer(s.from); s.from = null; }
    if (animate && old && !still.matches) { s.from = old; s.mix = 0; } else if (old) gl.deleteBuffer(old);
    wake();
  }
  function fit() {
    measure();
    for (const s of stages) if (s.data && (Math.abs(s.rect[2] - s.w) > 1 || Math.abs(s.rect[3] - s.h) > 1)) rebuild(s);
  }
  let timer; const later = () => { measure(); clearTimeout(timer); timer = setTimeout(fit, 140); };

  /* No WebGL: draw each shape once, in place. */
  function flat(s) {
    document.documentElement.classList.add('flat');
    if (s.make === S.timeline) return;
    if (s.make === S.face) return;
    const c = s.el.querySelector('canvas') || s.el.appendChild(document.createElement('canvas'));
    c.width = s.w * 2; c.height = s.h * 2;
    const g = c.getContext('2d'), on = s.el.closest('[data-ground]') ? '#fff' : '#210b0d';
    for (const k of [0, 1]) {
      g.fillStyle = k ? '#cf2a1c' : on;
      for (let i = 0; i < N * 4; i += 4) if (s.data[i + 3] === k) g.fillRect(s.data[i] * c.width, s.data[i + 1] * c.height, s.data[i + 2] * 2, s.data[i + 2] * 2);
    }
  }

  /* ---------- where in the story are we ---------- */
  function target() {
    const y = scrollY, mid = s => s.rect[1] + s.rect[3] / 2;
    let g = 0;
    for (let i = 1; i < stages.length; i++) {
      const s = stages[i], reach = Math.min(mid(s), s.rect[1] + vh * .3);
      const end = Math.min(reach - vh * .6, s.sect, document.documentElement.scrollHeight - vh - 2), start = end - vh * .62;
      const t = clamp((y - start) / (end - start), 0, 1);
      if (t > 0) g = i - 1 + t;
    }
    return g;
  }

  let g = 0, last = 0, raf = 0, idle = 0, intro = 0, t0 = 0, introBuf = null, clock = 0;
  const mouse = { x: -999, y: -999, tx: -999, ty: -999, f: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    if (mouse.tx < -900) { mouse.x = e.clientX; mouse.y = e.clientY; }
    mouse.tx = e.clientX; mouse.ty = e.clientY; mouse.f = Math.min(1, mouse.f + .12); wake();
  }, { passive: true });

  function wake() { idle = 0; if (!raf && ready && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  function frame(now) {
    raf = 0;
    const dt = Math.min(.05, (now - last) / 1000); last = now; clock += dt;
    const calm = still.matches, want = target(), ease = calm ? 1 : 1 - Math.exp(-dt * 6.5);
    g += (want - g) * ease; if (Math.abs(want - g) < .0008) g = want;
    if (calm) g = Math.round(g);
    if (introBuf) { t0 = t0 || now; intro = calm ? 1 : Math.min(1, (now - t0) / 2300); }
    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-dt * 12)); mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-dt * 12));
    mouse.f *= Math.exp(-dt * 1.7);
    const wantHl = mode === 'eco' ? 1 : 0; hl += (wantHl - hl) * (calm ? 1 : 1 - Math.exp(-dt * 6));

    let i = Math.min(Math.floor(g), stages.length - 1), t = g - i, a = stages[i], b = stages[Math.min(i + 1, stages.length - 1)];
    if (t === 0) b = a;
    let ba = a.buf, bb = b.buf, tt = t || 1;
    if (i === 0 && introBuf && intro < 1 && g < .02) { ba = introBuf; bb = a.buf; b = a; tt = 1 - Math.pow(1 - intro, 2.2); }
    else {
      if (introBuf && intro >= 1) { gl.deleteBuffer(introBuf); introBuf = null; }
      for (const s of stages) if (s.from) {
        s.mix = Math.min(1, s.mix + dt / 1.15);
        if (t === 0 && s === a) { ba = s.from; bb = s.buf; tt = s.mix; }
        if (s.mix >= 1) { if (ba === s.from) { ba = s.buf; tt = 1; } gl.deleteBuffer(s.from); s.from = null; }
      }
    }
    if (g > .96 || calm) document.documentElement.classList.remove('undeveloped');
    // Drop the ridge mask as the mountain dissolves, and raise it as it forms.
    const lift = introBuf ? 1 - S.clamp(intro * 1.25 - .25, 0, 1) : clamp(g * 1.6, 0, 1);
    mask.style.transform = `translateY(${(lift * 100).toFixed(2)}%)`;

    const y0 = scrollY - pad;
    canvas.style.transform = `translate3d(0,${y0}px,0)`;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (ba && bb) {
      gl.uniform4f(U.A, a.rect[0], a.rect[1] - y0, a.rect[2], a.rect[3]);
      gl.uniform4f(U.B, b.rect[0], b.rect[1] - y0, b.rect[2], b.rect[3]);
      gl.uniform2f(U.res, vw, vh + pad * 2);
      gl.uniform1f(U.t, tt); gl.uniform1f(U.dpr, dpr); gl.uniform1f(U.time, clock);
      gl.uniform1f(U.live, calm ? 0 : Math.max(0, 1 - g));
      gl.uniform3f(U.m, mouse.x, mouse.y + pad, calm ? 0 : mouse.f);
      const sp = LOCK.data && LOCK.data.spans && mode === 'eco' ? LOCK.data.spans[pick] : null;
      gl.uniform2f(U.h, sp ? sp[0] - .0005 : 0, sp ? sp[1] + .0005 : 1);
      gl.uniform1f(U.hs, b === LOCK ? hl : 0);
      zones.forEach((z, k) => gl.uniform3f(U['z' + k], z[1] - y0, z[1] + z[3] - y0, 0));
      quiet.fill(-9999); let k = 0;
      for (const w of boxes) if (w[3] > scrollY - 40 && w[1] < scrollY + vh + 40 && k < 96) { quiet[k++] = w[0]; quiet[k++] = w[1] - y0; quiet[k++] = w[2]; quiet[k++] = w[3] - y0; }
      gl.uniform4fv(U.q, quiet);
      const bind = (buf, loc, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };
      bind(ba, 0, 4); bind(bb, 1, 4); bind(rnd, 2, 2);
      gl.drawArrays(gl.POINTS, 0, N);
    }
    const busy = g !== want || introBuf || stages.some(s => s.from) || mouse.f > .01 || Math.abs(wantHl - hl) > .01 || (!calm && g < .9);
    idle = busy ? 0 : idle + 1;
    if (idle < 8 && !document.hidden) raf = requestAnimationFrame(frame);
  }

  /* ---------- menu: rides along, turns solid past the opening, marks the section ---------- */
  const nav = $('.top'), links = [...nav.querySelectorAll('.links a')], marks = links.map(a => $(a.getAttribute('href')));
  function menu() {
    nav.classList.toggle('solid', scrollY > innerHeight * .12);
    let on = -1; marks.forEach((m, i) => { if (m.getBoundingClientRect().top < innerHeight * .4) on = i; });
    links.forEach((a, i) => i === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  }
  nav.classList.add('fixed'); menu();
  addEventListener('scroll', menu, { passive: true });

  /* ---------- start ---------- */
  choose(pick);
  const fonts = document.fonts ? Promise.race([
    Promise.all([document.fonts.load('700 80px "Anek Devanagari"', 'रु'), document.fonts.load('700 80px "Anek Latin"')]),
    new Promise(r => setTimeout(r, 2500))
  ]).catch(() => { }) : Promise.resolve();

  Promise.all([fonts, S.faceReady()]).then(() => {
    if (gl) setup();
    // Hide the photo until the dots have drawn it. Without motion or WebGL it simply shows.
    if (gl && !still.matches && scrollY < innerHeight * .5) document.documentElement.classList.add('undeveloped');
    measure();
    rebuild(stages[0]);
    if (gl && scrollY < innerHeight * .5) introBuf = upload(S.scatter());
    g = 0; ready = !!gl; wake();
    // Build the rest between frames so the opening stays smooth.
    const queue = stages.slice(1);
    (function next() { const s = queue.shift(); if (!s) return; rebuild(s); setTimeout(next, 30); })();
    addEventListener('scroll', wake, { passive: true });
    addEventListener('resize', later);
    new ResizeObserver(later).observe(document.body);
    document.addEventListener('visibilitychange', wake);
    if (gl) {
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; });
      canvas.addEventListener('webglcontextrestored', () => { stages.forEach(s => { s.buf = s.from = null; }); introBuf = null; setup(); ready = true; vw = 0; measure(); stages.forEach(s => rebuild(s)); });
    }
  });
})();
