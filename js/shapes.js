/* Every picture on the page is the same 62,745 dots in a new arrangement.
   Each function takes a box in CSS pixels and returns a Float32Array of
   [x, y, size, accent] per dot, with x and y as fractions of that box. */
(function () {
  'use strict';
  const N = 62745;

  function rng(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

  /* Order dots loosely left to right so shapes flow into each other, not explode. */
  function order(P, seed) {
    const r = rng(seed), k = new Float32Array(N), idx = new Uint32Array(N);
    for (let i = 0; i < N; i++) { k[i] = P[i * 4] + (r() - .5) * .35; idx[i] = i; }
    idx.sort((a, b) => k[a] - k[b]);
    const out = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { const j = idx[i] * 4; out.set(P.subarray(j, j + 4), i * 4); }
    return out;
  }

  /* Turn a tone map (0..1 per cell) into exactly N dots by error diffusion. */
  function stipple(tone, W, H, size, seed) {
    const r = rng(seed);
    let k = 1;
    for (let it = 0; it < 14; it++) {
      let s = 0;
      for (let i = 0; i < tone.length; i++) s += Math.min(1, tone[i] * k);
      if (!s) break;
      k *= Math.min(3, N / s);
    }
    const e = new Float32Array(tone.length), pts = [];
    for (let i = 0; i < e.length; i++) e[i] = Math.min(1, tone[i] * k);
    for (let y = 0; y < H; y++) {
      const d = y & 1 ? -1 : 1;
      for (let q = 0; q < W; q++) {
        const x = d > 0 ? q : W - 1 - q, i = y * W + x, v = e[i];
        if (tone[i] <= 0) continue;
        const on = v > .5 + (r() - .5) * .35 ? 1 : 0, er = v - on;
        if (on) pts.push(i);
        if (x + d >= 0 && x + d < W) e[i + d] += er * .4375;
        if (y + 1 < H) {
          if (x - d >= 0 && x - d < W) e[i + W - d] += er * .1875;
          e[i + W] += er * .3125;
          if (x + d >= 0 && x + d < W) e[i + W + d] += er * .0625;
        }
      }
    }
    for (let i = pts.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0, t = pts[i]; pts[i] = pts[j]; pts[j] = t; }
    const P = new Float32Array(N * 4), m = pts.length || 1;
    for (let i = 0; i < N; i++) {
      const c = pts[i % m] || 0;
      P[i * 4] = ((c % W) + .5 + (r() - .5) * .9) / W;
      P[i * 4 + 1] = (((c / W) | 0) + .5 + (r() - .5) * .9) / H;
      P[i * 4 + 2] = size;
    }
    return P;
  }

  function grid(w, h, cells) {
    const s = Math.sqrt(cells / (w * h));
    return [Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s)), s];
  }

  /* Draw in greys on a canvas, then stipple the result. Brighter means denser. */
  function drawn(w, h, size, seed, paint, cells) {
    const [W, H, s] = grid(w, h, cells || 420000);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.scale(s, s);
    paint(g, w, h);
    const d = g.getImageData(0, 0, W, H).data, t = new Float32Array(W * H);
    for (let i = 0; i < t.length; i++) t[i] = d[i * 4] / 255 * (d[i * 4 + 3] / 255);
    return stipple(t, W, H, size, seed);
  }

  /* ---------- Himalaya: ridged noise, eroded by water, seen in perspective ---------- */
  const M = 400;
  let land = null;

  function terrain() {
    const r = rng(41), perm = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) { perm[i] = i; const a = r() * 6.2832; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0, t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
    const noise = (x, y) => {
      const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, a = X & 255, b = Y & 255;
      const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const n = (i, j, dx, dy) => { const p = perm[perm[a + i] + b + j]; return gx[p] * dx + gy[p] * dy; };
      const A = n(0, 0, fx, fy), B = n(1, 0, fx - 1, fy), C = n(0, 1, fx, fy - 1), D = n(1, 1, fx - 1, fy - 1);
      return (A + (B - A) * u + (C - A) * v + (A - B - C + D) * u * v) * 1.5;
    };
    const ridge = (x, y) => {
      let s = 0, a = .55, f = 1, w = 1;
      for (let o = 0; o < 7; o++) {
        let n = 1 - Math.abs(noise(x * f + o * 17.3, y * f + o * 9.1));
        n *= n * w; w = clamp(n * 1.9, 0, 1);
        s += n * a; a *= .48; f *= 2.07;
      }
      return s;
    };
    /* [across, depth, height, steepness] */
    const peaks = [[.60, .60, 1, 5.2], [.745, .67, .74, 6.5], [.44, .68, .66, 6.5], [.33, .60, .50, 7], [.86, .60, .50, 6.5], [.2, .66, .5, 6.5], [.52, .47, .28, 8], [.7, .46, .26, 8]];
    const h = new Float32Array(M * M);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
      const u = x / M, v = y / M;
      const wx = noise(u * 5 + 3, v * 5) * .045, wy = noise(u * 5, v * 5 + 7) * .045;
      let e = 0;
      for (const p of peaks) {
        const d = Math.hypot(u + wx - p[0], (v + wy - p[1]) * 1.1);
        e = Math.max(e, p[2] * (.5 * Math.exp(-d * p[3]) + .5 * Math.max(0, 1 - d * p[3] * .55)));
      }
      const n = ridge(u * 6.5 + wx * 6, v * 6.5 + wy * 6);
      h[y * M + x] = e * (.62 + .36 * n) + .055 * n * smooth(.1, .5, v);
    }
    /* Rain. Each drop carries soil downhill and cuts the gullies. */
    for (let k = 0; k < 52000; k++) {
      let x = 2 + r() * (M - 5), y = 2 + r() * (M - 5), dx = 0, dy = 0, sp = 1, wa = 1, sed = 0;
      for (let q = 0; q < 34; q++) {
        const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * M + ix;
        const a = h[i], b = h[i + 1], c = h[i + M], d = h[i + M + 1];
        const ax = (b - a) * (1 - fy) + (d - c) * fy, ay = (c - a) * (1 - fx) + (d - b) * fx;
        const hh = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
        dx = dx * .08 - ax * .92; dy = dy * .08 - ay * .92;
        const l = Math.hypot(dx, dy); if (l < 1e-7) break;
        dx /= l; dy /= l; x += dx; y += dy;
        if (x < 1 || y < 1 || x > M - 3 || y > M - 3) break;
        const jx = x | 0, jy = y | 0, gx2 = x - jx, gy2 = y - jy, j = jy * M + jx;
        const nh = h[j] * (1 - gx2) * (1 - gy2) + h[j + 1] * gx2 * (1 - gy2) + h[j + M] * (1 - gx2) * gy2 + h[j + M + 1] * gx2 * gy2;
        const dh = nh - hh, cap = Math.max(-dh * 90, .012) * sp * wa * .055;
        let am;
        if (sed > cap || dh > 0) { am = dh > 0 ? Math.min(dh, sed) : (sed - cap) * .25; sed -= am; }
        else { am = -Math.min((cap - sed) * .32, -dh * .8); sed -= am; }
        h[i] += am * (1 - fx) * (1 - fy); h[i + 1] += am * fx * (1 - fy); h[i + M] += am * (1 - fx) * fy; h[i + M + 1] += am * fx * fy;
        sp = Math.sqrt(Math.max(.05, sp * sp - dh * 30)); wa *= .97;
      }
    }
    return h;
  }

  function mountain(w, h) {
    if (!land) land = terrain();
    const L = land, [W, H] = grid(w, h, 460000), t = new Float32Array(W * H), top = new Float32Array(W);
    const at = (x, y) => {
      x = clamp(x, 0, M - 1.001); y = clamp(y, 0, M - 1.001);
      const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * M + i;
      return (L[k] * (1 - fx) + L[k + 1] * fx) * (1 - fy) + (L[k + M] * (1 - fx) + L[k + M + 1] * fx) * fy;
    };
    const wide = clamp(w / h, .6, 2.6), hx = wide > 1.3 ? .66 : .6;     // where the summit sits on screen
    const fov = .40 * wide, eye = .34, hor = .60 * H;
    const near = .16, far = .98, base = eye * .62;
    // Scale the view so the summit always lands just inside the top of the box.
    let hi = 0;
    for (let y = (near * M) | 0; y < M * .9; y++) for (let x = (M * .45) | 0; x < M * .75; x++) hi = Math.max(hi, (L[y * M + x] - base) / (y / M + .02));
    const K = (hor - .025 * H) / hi,  lx = -.62, ly = -.18, lz = .5;
    for (let sx = 0; sx < W; sx++) {
      let ymin = H;
      const ang = (sx / W - hx) * fov;
      for (let z = near; z < far; z += .0011 + z * .0007) {
        const u = (.60 + ang * (z + .35) * 1.05) * M, v = z * M;
        if (u < 1 || u > M - 2) continue;
        const g = at(u, v), py = hor - (g - base) * K / (z + .02);
        const yy = Math.floor(py);
        if (yy >= ymin) continue;
        const nx = at(u - 1, v) - at(u + 1, v), ny = at(u, v - 1) - at(u, v + 1), nz = .0135;
        const il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const lam = Math.max(0, (nx * lx + ny * ly + nz * lz) * il);
        const snow = smooth(.05, .34, g);
        let c = Math.pow(lam, 1.5) * (.34 + .95 * snow) + .012;
        c *= .55 + .45 * smooth(.2, .6, z);
        for (let y = Math.max(0, yy); y < ymin; y++) t[y * W + sx] = c;
        ymin = Math.max(0, yy);
        if (ymin === 0) break;
      }
      top[sx] = ymin / H;
    }
    const copy = w < 700 ? 118 / h : 86 / h;                            // keep the caption clear
    for (let y = 0; y < H; y++) {
      const f = 1 - smooth(1 - copy - .17, 1 - copy, y / H);
      for (let x = 0; x < W; x++) t[y * W + x] *= f;
    }
    const P = order(stipple(t, W, H, clamp(Math.sqrt(w * h / 460000) * 1.12, .85, 2), 5), 6);
    P.top = top;
    return P;
  }

  /* ---------- One block per group, as wide as its headcount, filled to its share ---------- */
  function blocks(groups, w, h, gap, seed) {
    const P = new Float32Array(N * 4), tot = groups.reduce((a, g) => a + g.n, 0);
    const free = w - gap * (groups.length - 1), size = clamp(Math.sqrt(free * h / N) * .62, .8, 2);
    let i = 0, x = 0; const spans = [], r = rng(seed + 100);
    for (const g of groups) {
      const j1 = r(), j2 = r(), gw = free * g.n / tot, cut = 1 - g.rate / 100;
      for (let k = 0; k < g.n && i < N; k++, i++) {
        const a = (k * .7548776662 + j1) % 1, b = (k * .5698402910 + j2) % 1, off = b < cut;
        P[i * 4] = (x + size / 2 + a * Math.max(0, gw - size)) / w;
        P[i * 4 + 1] = off ? b * (h - 5) / h : (b * (h - 5) + 5) / h;
        P[i * 4 + 2] = size;
        P[i * 4 + 3] = off ? 1 : 0;
      }
      spans.push([x / w, (x + gw) / w]);
      x += gw + gap;
    }
    const out = order(P, seed); out.spans = spans; return out;
  }
  const education = (w, h) => blocks([{ n: 21296, rate: 41.29 }, { n: 34462, rate: 71.29 }, { n: 6987, rate: 83.05 }], w, h, w > 700 ? 10 : 5, 11);
  const countries = (w, h) => blocks(window.ECON.map(e => ({ n: e[1], rate: e[2] })), w, h, w > 1000 ? 2.5 : w > 600 ? 1.5 : .6, 12);

  /* ---------- 18 firms, three questions ---------- */
  function firms(w, h) {
    const r = rng(21), yes = [18, 11, 8], cols = w > 640 ? 18 : 9, rows = 18 / cols, rh = h / 3;
    const label = w > 640 ? 74 : 72, pitch = w / cols, R = Math.min(pitch * .43, (rh - label) / rows * .43);
    const D = [], ringW = .13;
    for (let q = 0; q < 3; q++) for (let f = 0; f < 18; f++) {
      const col = f % cols, row = (f / cols) | 0;
      D.push([pitch * col + R, q * rh + label + R + row * R * 2.35, f < yes[q]]);
    }
    const tot = D.reduce((a, d) => a + (d[2] ? 1 : ringW), 0), P = new Float32Array(N * 4);
    let i = 0;
    D.forEach((d, di) => {
      const n = di === D.length - 1 ? N - i : Math.round(N * (d[2] ? 1 : ringW) / tot);
      for (let k = 0; k < n && i < N; k++, i++) {
        let x, y;
        if (d[2]) {                                                    // a ball, lit from the upper left
          for (let g = 0; g < 30; g++) {
            const a = r() * 6.2832, m = Math.sqrt(r()); x = Math.cos(a) * m; y = Math.sin(a) * m;
            const lit = Math.max(0, (-x * .55 - y * .6 + Math.sqrt(Math.max(0, 1 - x * x - y * y)) * .62));
            if (r() > lit * .97) break;
          }
        } else { const a = r() * 6.2832, m = .95 + (r() - .5) * .06; x = Math.cos(a) * m; y = Math.sin(a) * m; }
        P[i * 4] = (d[0] + x * R) / w; P[i * 4 + 1] = (d[1] + y * R) / h;
        P[i * 4 + 2] = d[2] ? clamp(R * .036, .75, 1.15) : 1.1; P[i * 4 + 3] = d[2] ? 0 : 1;
      }
    });
    return order(P, 22);
  }

  /* ---------- Rupee sign in the manner of a banknote plate ---------- */
  function rupee(w, h) {
    const s = Math.min(w, h);
    return order(drawn(w, h, clamp(s / 480, .8, 1.35), 31, (g) => {
      g.translate(w / 2, h / 2);
      g.lineWidth = s / 640; g.strokeStyle = 'rgba(255,255,255,.62)';
      const rose = (r0, amp, lobes, turns) => {
        for (let k = 0; k < turns; k++) {
          g.beginPath();
          for (let a = 0; a <= 720; a++) {
            const t = a / 720 * 6.28319, q = r0 + amp * Math.sin(lobes * t + k / turns * 6.28319);
            const x = Math.cos(t) * q, y = Math.sin(t) * q; a ? g.lineTo(x, y) : g.moveTo(x, y);
          }
          g.stroke();
        }
      };
      rose(s * .425, s * .062, 18, 12); rose(s * .318, s * .042, 12, 9);
      g.beginPath(); g.arc(0, 0, s * .272, 0, 7); g.fillStyle = '#000'; g.fill();
      const L = document.createElement('canvas'), z = 900; L.width = L.height = z;
      const q = L.getContext('2d'); q.textAlign = 'center'; q.textBaseline = 'alphabetic';
      q.font = '700 620px "Anek Devanagari","Nirmala UI","Noto Sans Devanagari",sans-serif';
      const m = q.measureText('रु'), gw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, gh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      const k = 640 / Math.max(gw, gh);
      q.setTransform(k, 0, 0, k, z / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2 * k, z / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 * k);
      q.fillStyle = '#fff'; q.fillText('रु', 0, 0);
      q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'source-in';
      const l = q.createLinearGradient(130, 130, 770, 770); l.addColorStop(0, '#fff'); l.addColorStop(.55, '#cfcfcf'); l.addColorStop(1, '#6a6a6a');
      q.fillStyle = l; q.fillRect(0, 0, z, z);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#000'; const u = s * .66;
      g.drawImage(L, -u / 2, -u / 2, u, u);
    }, 520000), 32);
  }

  /* ---------- Timeline: fill whatever bars the page has laid out ---------- */
  function timeline(w, h, el) {
    const r = rng(51), box = el.getBoundingClientRect();
    const B = [...el.querySelectorAll('.bar')].map(b => { const q = b.getBoundingClientRect(); return { x: q.left - box.left, y: q.top - box.top, w: q.width, h: q.height, s: b.closest('.study') ? 1 : 0 }; });
    const tot = B.reduce((a, b) => a + b.w * b.h, 0) || 1, P = new Float32Array(N * 4), size = clamp(Math.sqrt(tot / N) * 1.05, .8, 1.5);
    let i = 0;
    B.forEach((b, bi) => {
      const n = bi === B.length - 1 ? N - i : Math.round(N * b.w * b.h / tot);
      for (let k = 0; k < n && i < N; k++, i++) {
        const v = Math.pow(r(), .62);                                  // sparse at the start, solid by the end
        P[i * 4] = (b.x + v * b.w) / w; P[i * 4 + 1] = (b.y + r() * b.h) / h;
        P[i * 4 + 2] = size; P[i * 4 + 3] = b.s;
      }
    });
    return order(P, 52);
  }

  /* ---------- An open door, with the wide lintel of a Newar doorway ---------- */
  function door(w, h) {
    return order(drawn(w, h, clamp(Math.min(w, h * .8) / 430, .85, 1.45), 61, (g) => {
      const u = Math.min(w / 8.6, h / 10.4), cx = w / 2, y0 = h / 2 - u * 4.9;
      g.translate(cx, y0); g.scale(u, u);
      const poly = (p, c) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); g.fillStyle = c; g.fill(); };
      const grad = (x0, a, x1, b, s) => { const l = g.createLinearGradient(x0, a, x1, b); s.forEach(q => l.addColorStop(q[0], q[1])); return l; };
      const G = v => `rgb(${v},${v},${v})`;
      // light on the floor
      poly([[-1.5, 7.72], [1.5, 7.72], [3.9, 10.3], [-3.9, 10.3]], grad(0, 7.7, 0, 10.3, [[0, G(170)], [1, G(0)]]));
      // light inside
      poly([[-1.5, 1.5], [1.5, 1.5], [1.5, 7.3], [-1.5, 7.3]], grad(0, 1.5, 0, 7.3, [[0, G(200)], [1, G(255)]]));
      // leaves swung toward us
      for (const s of [-1, 1]) {
        poly([[1.5 * s, 1.5], [2.95 * s, 1.02], [2.95 * s, 8.25], [1.5 * s, 7.3]], grad(1.5 * s, 0, 2.95 * s, 0, [[0, G(s < 0 ? 34 : 92)], [1, G(s < 0 ? 16 : 44)]]));
        for (let k = 0; k < 4; k++) {
          const a = (k + .12) / 4, b = (k + .88) / 4, f = (t, q) => { const T = 1.5 - .48 * q, Bm = 7.3 + .95 * q; return [(1.5 + 1.45 * q) * s, T + (Bm - T) * t]; };
          const p = [f(a, .16), f(a, .84), f(b, .84), f(b, .16)];
          g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath();
          g.strokeStyle = G(s < 0 ? 120 : 190); g.lineWidth = .045; g.stroke();
        }
      }
      // lintel and sill, running far past the opening
      const beam = (y, d, x, v) => poly([[-x, y], [x, y], [x - .16, y + d], [-x + .16, y + d]], v);
      beam(.86, .30, 3.95, G(215)); beam(1.2, .12, 3.3, G(120)); beam(.42, .34, 3.45, G(150)); beam(.12, .2, 2.7, G(90));
      for (let i = -14; i <= 14; i++) { g.beginPath(); g.arc(i * .235, .595, .072, 0, 7); g.fillStyle = '#000'; g.fill(); }
      for (let i = -24; i <= 24; i++) poly([[i * .155 - .045, 1.02], [i * .155, .92], [i * .155 + .045, 1.02], [i * .155, 1.12]], '#000');
      poly([[-2.0, 7.36], [2.0, 7.36], [2.0, 7.66], [-2.0, 7.66]], G(215));
    }), 62);
  }

  /* ---------- Portrait: light areas of the photo become dense dots ---------- */
  let faceImg = null;
  const faceReady = () => new Promise(done => {
    const i = new Image(); i.onload = () => { faceImg = i; done(); }; i.onerror = done; i.src = window.FACE;
  });
  function face(w, h) {
    if (!faceImg) return scatter();
    return order(drawn(w, h, clamp(Math.min(w, h) / 520, .8, 1.6), 81, (g) => g.drawImage(faceImg, 0, 0, w, h), 520000), 82);
  }

  function scatter() {
    const r = rng(71), P = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { P[i * 4] = i / N; P[i * 4 + 1] = -.35 + 1.35 * r(); P[i * 4 + 2] = 1; }
    return P;
  }

  window.SHAPES = { N, rng, clamp, mountain, education, countries, firms, rupee, timeline, door, face, faceReady, scatter };
})();
