'use strict';
/*
 * Strecke: Mittellinie als geschlossener Spline, daraus wird die komplette
 * Karte Pixel für Pixel erzeugt (Asphalt, Linien, Curbs, Gras, Deko).
 * Ergebnis: base-Canvas (unter den Autos), over-Canvas (Bäume, über den Autos),
 * surf-Map (0 = Gras, 1 = Straße, 2 = Hindernis) und 14 Startplätze.
 */
const Track = (() => {
  const W = 750, H = 535;      // Weltgröße in Pixeln
  const HALF = 24;             // halbe Streckenbreite
  const STEP = 1.5;            // Abstand der Mittellinien-Samples
  const SURF_GRASS = 0, SURF_ROAD = 1, SURF_SOLID = 2;

  // Kontrollpunkte der Mittellinie (in Fahrtrichtung), Weltkoordinaten * 2
  const PTS = [
    [1250, 962], [980, 962], [600, 962], [300, 962], [170, 945], [110, 880],
    [105, 760], [140, 670], [230, 635], [340, 650], [460, 720], [580, 780],
    [668, 775], [722, 712], [728, 640], [680, 565], [560, 505], [400, 485],
    [230, 482], [140, 455], [105, 385], [105, 250], [140, 165], [230, 135],
    [380, 145], [490, 200], [620, 320], [760, 450], [880, 570], [940, 615],
    [1005, 600], [1030, 540], [995, 465], [900, 370], [770, 245], [682, 198],
    [628, 150], [650, 100], [720, 82], [820, 84], [910, 108], [975, 175],
    [1035, 275], [1095, 365], [1165, 400], [1222, 368], [1238, 280],
    [1232, 180], [1262, 105], [1335, 78], [1400, 125], [1415, 230],
    [1415, 420], [1395, 520], [1320, 570], [1215, 572], [1160, 622],
    [1142, 700], [1168, 768], [1245, 792], [1340, 795], [1400, 840],
    [1408, 905], [1350, 955],
  ].map(p => [p[0] / 2, p[1] / 2]);

  const START_X = 300, START_Y = 481;   // Start-/Ziellinie (Fahrtrichtung: links)

  // ---------- Farben ----------
  const C = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  const hex = h => C(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
  const shade = (c, f) => C(
    Math.min(255, (c & 255) * f) | 0,
    Math.min(255, ((c >> 8) & 255) * f) | 0,
    Math.min(255, ((c >> 16) & 255) * f) | 0);
  const COL = {
    grass: hex('#69a84c'), grassD: hex('#5d9a43'), grassL: hex('#77b558'),
    road: hex('#b1b2b6'), roadD: hex('#a6a7ab'), roadL: hex('#bbbcc0'),
    line: hex('#f7f7f7'), sand: hex('#eedcae'),
    curbR: hex('#d93030'), curbW: hex('#f4f4f4'),
    black: hex('#22232a'),
  };

  function rnd(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  // ---------- Mittellinie (zentripetaler Catmull-Rom-Spline) ----------
  function centerline() {
    const n = PTS.length, dense = [];
    const knot = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let i = 0; i < n; i++) {
      const p0 = PTS[(i + n - 1) % n], p1 = PTS[i], p2 = PTS[(i + 1) % n], p3 = PTS[(i + 2) % n];
      const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
      for (let s = 0; s < 24; s++) {
        const t = t1 + (t2 - t1) * s / 24, pt = [0, 0];
        for (let k = 0; k < 2; k++) {
          const a1 = (t1 - t) / (t1 - t0) * p0[k] + (t - t0) / (t1 - t0) * p1[k];
          const a2 = (t2 - t) / (t2 - t1) * p1[k] + (t - t1) / (t2 - t1) * p2[k];
          const a3 = (t3 - t) / (t3 - t2) * p2[k] + (t - t2) / (t3 - t2) * p3[k];
          const b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2;
          const b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3;
          pt[k] = (t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2;
        }
        dense.push(pt);
      }
    }
    // gleichmäßig nach Bogenlänge neu abtasten
    const out = [];
    let carry = 0;
    for (let i = 0; i < dense.length; i++) {
      const a = dense[i], b = dense[(i + 1) % dense.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let d = carry;
      while (d < len) {
        out.push({ x: a[0] + (b[0] - a[0]) * d / len, y: a[1] + (b[1] - a[1]) * d / len });
        d += STEP;
      }
      carry = d - len;
    }
    const m = out.length;
    for (let i = 0; i < m; i++) {
      const p = out[(i + m - 1) % m], q = out[(i + 1) % m];
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      out[i].tx = (q.x - p.x) / l; out[i].ty = (q.y - p.y) / l;
    }
    // Curbs: an der Kurvenaußenseite enger Kurven (-1 = links, 1 = rechts, 0 = keiner)
    const K = 6, core = new Int8Array(m);
    for (let i = 0; i < m; i++) {
      const a = out[(i + m - K) % m], b = out[(i + K) % m];
      let da = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx);
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const kappa = da / (2 * K * STEP);
      if (Math.abs(kappa) > 1 / 70) core[i] = kappa > 0 ? -1 : 1;
    }
    for (let i = 0; i < m; i++) {                    // sehr kurze Stücke verwerfen
      if (!core[i] || core[(i + m - 1) % m]) continue;
      let len = 0;
      while (core[(i + len) % m] && len < m) len++;
      if (len < 12) for (let j = 0; j < len; j++) core[(i + j) % m] = 0;
    }
    for (let i = 0; i < m; i++) {
      let c = core[i];
      for (let j = 1; j <= 10 && !c; j++) c = core[(i + j) % m] || core[(i + m - j) % m];
      out[i].curb = c;
    }
    return out;
  }

  function build() {
    const samples = centerline();
    const base = new Uint32Array(W * H);
    const over = new Uint32Array(W * H);     // transparent = 0
    const surf = new Uint8Array(W * H);

    // ---------- Distanzfeld zur Mittellinie ----------
    const R = HALF + 7;
    const dist2 = new Float32Array(W * H).fill(1e9);
    const near = new Int32Array(W * H);
    samples.forEach((s, i) => {
      const x0 = Math.max(0, Math.floor(s.x - R)), x1 = Math.min(W - 1, Math.ceil(s.x + R));
      const y0 = Math.max(0, Math.floor(s.y - R)), y1 = Math.min(H - 1, Math.ceil(s.y + R));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - s.x, dy = y + 0.5 - s.y, d = dx * dx + dy * dy, p = y * W + x;
        if (d < dist2[p]) { dist2[p] = d; near[p] = i; }
      }
    });

    // ---------- Gras, Asphalt, Linien, Curbs ----------
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x, d = Math.sqrt(dist2[p]), r = rnd(x, y);
      let col = r < 0.07 ? COL.grassD : r > 0.94 ? COL.grassL : COL.grass, sf = SURF_GRASS;
      if (d <= HALF) {
        sf = SURF_ROAD;
        col = (d > HALF - 3.7 && d <= HALF - 2.5) ? COL.line
          : r < 0.06 ? COL.roadD : r > 0.95 ? COL.roadL : COL.road;
      } else if (d <= HALF + 4.5) {
        const s = samples[near[p]];
        const side = s.tx * (y + 0.5 - s.y) - s.ty * (x + 0.5 - s.x) > 0 ? 1 : -1;
        if (s.curb === side) {
          sf = SURF_ROAD;
          col = (Math.floor(near[p] * STEP / 5) & 1) ? COL.curbR : COL.curbW;
        } else if (d <= HALF + 2.5) { sf = SURF_ROAD; col = COL.sand; }
      }
      base[p] = col; surf[p] = sf;
    }

    // ---------- Zeichenhelfer ----------
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const put = (buf, x, y, c) => { if (inside(x, y)) buf[y * W + x] = c; };
    const darken = (x, y, f) => { if (inside(x, y)) base[y * W + x] = shade(base[y * W + x], f); };
    const roadDist = (x, y) => inside(x | 0, y | 0) ? Math.sqrt(dist2[(y | 0) * W + (x | 0)]) : 1e9;
    // true, wenn das Rechteck die Strecke nicht berührt
    function free(x, y, w, h, margin) {
      for (let j = y; j <= y + h; j += 2) for (let i = x; i <= x + w; i += 2)
        if (roadDist(i, j) < HALF + margin) return false;
      return true;
    }
    function solid(x, y, w, h) {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (inside(i, j)) surf[j * W + i] = SURF_SOLID;
    }

    // Außenrahmen (gestrichelt) + feste Weltgrenze
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (e < 3) surf[y * W + x] = SURF_SOLID;
      if (e <= 8 && surf[y * W + x] !== SURF_ROAD) {
        const along = (y === e || y === H - 1 - e) ? x : y;
        base[y * W + x] = (e === 5 || e === 6) && (along % 14) < 8 ? COL.line : COL.grassD;
      }
    }

    // Start-/Ziellinie (Schachbrett)
    for (let y = START_Y - HALF; y < START_Y + HALF; y++) for (let x = START_X - 3; x < START_X + 3; x++)
      if (roadDist(x, y) <= HALF)
        put(base, x, y, ((((x - START_X + 3) / 3) | 0) + ((y / 3) | 0)) & 1 ? COL.black : COL.line);

    // Richtungspfeile vor der Linie
    for (let i = 0; i < 6; i++) for (let dy = -5; dy <= 5; dy++) for (let t = 0; t < 4; t++)
      put(base, 188 + i * 13 + Math.abs(dy) + t, START_Y + dy, COL.line);

    // 14 Startplätze (7 Reihen, versetzt)
    const grid = [];
    for (let k = 0; k < 14; k++) {
      const col = k >> 1, row = k & 1;
      const gx = START_X + 17 + col * 26 + row * 13, gy = START_Y + (row ? 10 : -10);
      grid.push({ x: gx, y: gy, a: Math.PI });
      for (let dy = -7; dy <= 7; dy++) put(base, gx - 12, gy + dy, COL.line);
      for (let dx = 0; dx < 4; dx++) { put(base, gx - 12 + dx, gy - 7, COL.line); put(base, gx - 12 + dx, gy + 7, COL.line); }
    }

    // ---------- Deko ----------
    function building(x, y, w, h) {
      if (!free(x, y, w, h, 6)) return;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) darken(x + i + 4, y + j + 4, 0.78);
      const top = hex('#cfd3d8'), left = hex('#b9bec5'), right = hex('#8f959d'), bot = hex('#7c828a'), edge = hex('#4c5159');
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const dl = i, dr = w - 1 - i, dt = j, db = h - 1 - j, m = Math.min(dl, dr, dt, db);
        let c = m === dt ? top : m === dl ? left : m === dr ? right : bot;
        if (m === 0) c = edge;
        else if ((m === dt) + (m === dl) + (m === dr) + (m === db) > 1) c = hex('#e3e6ea');
        put(base, x + i, y + j, c);
      }
      solid(x, y, w, h);
    }
    function barrier(x, y, w, h) {
      if (!free(x, y, w, h, 5)) return;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) darken(x + i + 2, y + j + 2, 0.8);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const m = Math.min(i, j, w - 1 - i, h - 1 - j);
        put(base, x + i, y + j, m === 0 ? hex('#7a1c1c') : (((i + j) >> 2) & 1) ? COL.curbR : COL.curbW);
      }
      solid(x, y, w, h);
    }
    function tyres(x, y, count) {
      if (!free(x, y, count * 7, 7, 5)) return;
      const cols = [hex('#2b2b30'), hex('#c93030'), hex('#ececec')];
      for (let k = 0; k < count; k++) for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
        const d = Math.hypot(i - 3, j - 3);
        if (d <= 3.4 && d >= 1.3) put(base, x + k * 7 + i, y + j, d > 2.6 ? hex('#1b1b1f') : cols[k % 3]);
      }
      solid(x, y, count * 7, 7);
    }
    // Blätterdach als Maske zeichnen (auf "over", Schatten auf "base")
    function canopy(cx, cy, r, leaf) {
      const n = 2 * r + 3, mask = new Int8Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
        mask[j * n + i] = leaf(i - r - 1, j - r - 1);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const v = mask[j * n + i];
        if (!v) continue;
        const x = cx + i - r - 1, y = cy + j - r - 1;
        const border = !i || !j || i === n - 1 || j === n - 1 ||
          !mask[j * n + i - 1] || !mask[j * n + i + 1] || !mask[(j - 1) * n + i] || !mask[(j + 1) * n + i];
        put(over, x, y, border ? hex('#2a6622') : v === 3 ? hex('#8ed05c') : v === 2 ? hex('#57a83b') : hex('#3f8e30'));
        if (inside(x + 3, y + 4) && !over[(y + 4) * W + x + 3]) darken(x + 3, y + 4, 0.8);
      }
    }
    function palm(cx, cy) {
      if (roadDist(cx, cy) < HALF + 9) return;
      const r = 13, phase = rnd(cx, cy) * 6.283, fronds = 7;
      canopy(cx, cy, r, (dx, dy) => {
        const rr = Math.hypot(dx, dy);
        if (rr > r) return 0;
        if (rr < 2) return 1;
        let a = (Math.atan2(dy, dx) + phase) * fronds / (2 * Math.PI);
        a -= Math.floor(a) + 0.5;                       // -0.5..0.5 innerhalb eines Wedels
        const width = 0.5 * (1 - Math.pow(rr / r, 1.6)) + 0.04;
        if (Math.abs(a) > width) return 0;
        return Math.abs(a) < 0.07 ? 3 : a < 0 ? 1 : 2;
      });
    }
    function bush(cx, cy) {
      if (roadDist(cx, cy) < HALF + 9) return;
      canopy(cx, cy, 6, (dx, dy) => {
        if (Math.hypot(dx, dy) > 5.6 + rnd(cx + dx, cy + dy) * 0.8) return 0;
        const r = rnd(cx * 3 + dx, cy * 3 + dy);
        return r > 0.8 ? 3 : r > 0.45 ? 2 : 1;
      });
    }

    building(105, 122, 78, 52);        // Insel oben links
    building(218, 172, 36, 34);
    building(252, 30, 30, 28);
    building(530, 34, 36, 26);
    building(655, 200, 18, 30);        // Insel oben rechts
    building(100, 364, 70, 66);        // Insel unten links
    building(398, 402, 132, 46);       // Boxengebäude
    barrier(192, 126, 16, 46);
    barrier(254, 292, 10, 30);
    barrier(657, 100, 10, 24);
    barrier(540, 238, 30, 9);
    barrier(606, 340, 36, 9);
    barrier(30, 22, 34, 10);
    tyres(424, 388, 9);

    [[42, 35], [237, 40], [557, 132], [275, 195], [582, 237], [205, 287], [197, 387],
     [510, 357], [712, 362], [45, 487], [724, 510], [714, 26], [120, 196], [437, 222],
     [663, 150], [662, 334], [470, 262], [600, 26]].forEach(p => palm(p[0], p[1]));
    [[112, 22], [126, 22], [140, 22], [154, 22], [168, 22], [182, 22], [18, 208], [18, 222],
     [18, 236], [18, 250], [580, 30], [625, 336]].forEach(p => bush(p[0], p[1]));

    const toCanvas = buf => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.buffer), W, H), 0, 0);
      return c;
    };
    return { W, H, HALF, base: toCanvas(base), over: toCanvas(over), surf, samples, grid };
  }

  return { build, SURF_GRASS, SURF_ROAD, SURF_SOLID };
})();
