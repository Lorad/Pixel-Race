'use strict';
(() => {
  const MAX_CARS = 14;
  const VIEW_H = 160;          // sichtbare Welt-Pixel in der Höhe (ungefähr)
  const DT = 1 / 120;          // fester Physik-Schritt

  // Fahrphysik
  const MAX_SPEED = 175, MAX_REVERSE = 45;
  const ACCEL = 135, BRAKE = 300, REV_ACCEL = 90;
  const CAR_RADIUS = 5.5;
  const SKID_SLIP = 24;        // Quergeschwindigkeit, ab der die Reifen Spuren ziehen
  const FUEL_RATE = 0.0055;    // Tankanteil pro Sekunde bei Vollgas (ein Tank reicht für etwa 8 Runden)
  const LIMP_SPEED = 40;       // Tempo mit leerem Tank (reicht, um in die Box zu rollen)
  const EDGE_RESET = 13;       // Abstand zum Kartenrand: äußere (gestrichelte) Linie erreicht

  const track = Track.build();
  const root = document.getElementById('game');
  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  // ---------- Autos ----------
  const cars = [];
  function addCar(slot) {
    if (cars.length >= MAX_CARS || cars.some(c => c.slot === slot)) return null;
    const g = track.grid[slot];
    const car = {
      slot, x: g.x, y: g.y, a: g.a, vx: 0, vy: 0, steer: 0,
      slip: 0, grass: false, curb: false, braking: false, hit: 0, skid: false, wheels: null, lastOn: nearest(g.x, g.y).i,
      input: { steer: 0, gas: 0, brake: 0 },
      fuel: 1, tyre: 'medium', wear: 0, pit: null,
      team: slot >> 1,
      // 7 Teams mit je 2 Autos: gleiche Teamfarbe, zweites Auto mit dunklen Streifen
      gfx: Sprites.carFrames(Track.TEAMS[slot >> 1], slot & 1 ? '#22232a' : '#f5f5f5'),
    };
    cars.push(car);
    return car;
  }
  // nächster Punkt der Mittellinie: { i: Sample-Index, d: Abstand }
  function nearest(x, y) {
    const S = track.samples;
    let i = 0, best = 1e18;
    for (let k = 0; k < S.length; k++) {
      const dx = S[k].x - x, dy = S[k].y - y, d = dx * dx + dy * dy;
      if (d < best) { best = d; i = k; }
    }
    return { i, d: Math.sqrt(best) };
  }
  const player = addCar(0);

  // Äußere Linie am Kartenrand getroffen -> zurück auf die Stelle, an der die Strecke verlassen wurde
  function checkOffTrack(c) {
    if (surfAt(c.x, c.y) !== Track.SURF_GRASS) { c.lastOn = nearest(c.x, c.y).i; return; }
    if (Math.min(c.x, c.y, track.W - c.x, track.H - c.y) > EDGE_RESET) return;
    const s = track.samples[c.lastOn];
    c.x = s.x; c.y = s.y; c.a = Math.atan2(s.ty, s.tx);
    c.vx = c.vy = 0; c.steer = 0; c.wheels = null;
    if (c === player) Sfx.reset();
  }

  const surfAt = (x, y) => {
    x |= 0; y |= 0;
    return x < 0 || y < 0 || x >= track.W || y >= track.H ? Track.SURF_SOLID : track.surf[y * track.W + x];
  };
  const blocked = (x, y, a) => {
    const fx = Math.cos(a) * 6, fy = Math.sin(a) * 6;
    return surfAt(x, y) === Track.SURF_SOLID || surfAt(x + fx, y + fy) === Track.SURF_SOLID ||
      surfAt(x - fx, y - fy) === Track.SURF_SOLID;
  };

  function stepCar(c) {
    const inp = c.input;
    // Lenkung weich nachführen
    const rate = (inp.steer === 0 ? 9 : 6) * DT;
    c.steer += Math.max(-rate, Math.min(rate, inp.steer - c.steer));

    let fx = Math.cos(c.a), fy = Math.sin(c.a);
    const speed = c.vx * fx + c.vy * fy;
    const sp = Math.abs(speed);
    const g = Tyres.grip(c);               // Haftung: Mischung und Zustand der Reifen
    const yaw = c.steer * 3.2 * Math.min(1, sp / 45) * (1 - (0.32 + (1 - g) * 0.5) * Math.min(1, sp / MAX_SPEED));
    c.a += yaw * DT * (speed >= 0 ? 1 : -1);
    fx = Math.cos(c.a); fy = Math.sin(c.a);

    let vf = c.vx * fx + c.vy * fy;        // Geschwindigkeit längs
    let vl = -c.vx * fy + c.vy * fx;       // Geschwindigkeit quer
    const grass = surfAt(c.x, c.y) === Track.SURF_GRASS;
    let top = grass ? MAX_SPEED * 0.45 : MAX_SPEED * (1 + (g - 1) * 0.15);
    if (c.fuel <= 0) top = Math.min(top, LIMP_SPEED);

    if (inp.gas && vf < top) vf = Math.min(top, vf + ACCEL * g * (1 - 0.55 * Math.max(0, vf) / MAX_SPEED) * DT);
    if (inp.brake) {
      if (vf > 0) vf = Math.max(0, vf - BRAKE * g * DT);
      else if (!inp.gas) vf = Math.max(-MAX_REVERSE, vf - REV_ACCEL * DT);
    }
    if (!inp.gas && !inp.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 35 * DT);   // ausrollen
    if (vf > top) vf -= (vf - top) * Math.min(1, 3.5 * DT);                              // Gras bremst
    vl *= Math.exp(-(grass ? 4 : 9 * g) * DT);                                             // Seitenhaftung

    c.vx = fx * vf - fy * vl;
    c.vy = fy * vf + fx * vl;
    c.slip = Math.abs(vl); c.grass = grass;
    c.braking = inp.brake > 0 && vf > 40;
    c.skid = !grass && (c.slip > SKID_SLIP || c.braking);                    // starke Kurve oder Bremsen

    // Verbrauch und Reifenabnutzung
    const r = Math.min(1, Math.abs(vf) / MAX_SPEED);
    if (inp.gas) c.fuel = Math.max(0, c.fuel - FUEL_RATE * (0.5 + 0.5 * r) * DT);
    c.wear = Math.min(1, c.wear + Tyres.wearPerSecond(c, { r, slip: c.slip, gas: inp.gas > 0, braking: c.braking, grass }) * DT);

    const wx = fx * 5, wy = fy * 5, sx = -fy * 4, sy = fx * 4;                // steht ein Rad auf dem Curb?
    c.curb = surfAt(c.x, c.y) === Track.SURF_CURB ||
      surfAt(c.x + wx + sx, c.y + wy + sy) === Track.SURF_CURB || surfAt(c.x + wx - sx, c.y + wy - sy) === Track.SURF_CURB ||
      surfAt(c.x - wx + sx, c.y - wy + sy) === Track.SURF_CURB || surfAt(c.x - wx - sx, c.y - wy - sy) === Track.SURF_CURB;

    const nx = c.x + c.vx * DT;
    if (blocked(nx, c.y, c.a)) { c.hit = Math.max(c.hit, Math.abs(c.vx)); c.vx *= -0.3; c.vy *= 0.8; } else c.x = nx;
    const ny = c.y + c.vy * DT;
    if (blocked(c.x, ny, c.a)) { c.hit = Math.max(c.hit, Math.abs(c.vy)); c.vy *= -0.3; c.vx *= 0.8; } else c.y = ny;
  }

  // ---------- Reifenspuren ----------
  // Eigene Ebene zwischen Strecke und Autos. Ein Ringpuffer merkt sich die
  // gesetzten Pixel und löscht die ältesten wieder, damit die Strecke nicht zuläuft.
  const marks = document.createElement('canvas');
  marks.width = track.W; marks.height = track.H;
  const mctx = marks.getContext('2d');
  mctx.fillStyle = '#1f2026';
  const MARK_MAX = 30000, markBuf = new Int16Array(MARK_MAX * 2);
  let markCount = 0;
  function markPixel(x, y) {
    const sf = surfAt(x, y);
    if (sf !== Track.SURF_ROAD && sf !== Track.SURF_CURB) return;
    const k = (markCount % MARK_MAX) * 2;
    if (markCount >= MARK_MAX) mctx.clearRect(markBuf[k], markBuf[k + 1], 1, 1);
    markBuf[k] = x; markBuf[k + 1] = y; markCount++;
    mctx.fillRect(x, y, 1, 1);
  }
  function layMarks(c) {
    if (!c.skid) { c.wheels = null; return; }
    const fx = Math.cos(c.a), fy = Math.sin(c.a);
    const w = [c.x - fx * 5 + fy * 4, c.y - fy * 5 - fx * 4, c.x - fx * 5 - fy * 4, c.y - fy * 5 + fx * 4];  // Hinterräder
    const p = c.wheels || w;
    for (let i = 0; i < 4; i += 2) {
      const dx = w[i] - p[i], dy = w[i + 1] - p[i + 1];
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
      for (let s = 1; s <= n; s++) markPixel(Math.floor(p[i] + dx * s / n), Math.floor(p[i + 1] + dy * s / n));
    }
    c.wheels = w;
  }

  function collideCars() {
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= CAR_RADIUS * 2 || d === 0 || a.pit || b.pit) continue;
      dx /= d; dy /= d;
      const push = (CAR_RADIUS * 2 - d) / 2;
      if (!blocked(a.x - dx * push, a.y - dy * push, a.a)) { a.x -= dx * push; a.y -= dy * push; }
      if (!blocked(b.x + dx * push, b.y + dy * push, b.a)) { b.x += dx * push; b.y += dy * push; }
      const rel = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
      if (rel < 0) {
        a.hit = Math.max(a.hit, -rel); b.hit = Math.max(b.hit, -rel);
        const imp = rel * 0.8;
        a.vx += dx * imp; a.vy += dy * imp;
        b.vx -= dx * imp; b.vy -= dy * imp;
      }
    }
  }

  // ---------- Steuerung ----------
  const held = { left: false, right: false, gas: false, brake: false };
  const keys = { left: false, right: false, gas: false, brake: false };
  const pointers = new Map();
  const view = { w: 0, h: 0, px: 1, portrait: false, splitSteer: 0, splitPedal: 0 };
  const btn = {};
  ['left', 'right', 'brake', 'gas'].forEach(n => { btn[n] = document.getElementById('btn-' + n); });

  // Bildschirmposition -> gedrückte Taste. Die ganze linke Hälfte lenkt,
  // die ganze rechte Hälfte ist Bremse/Gas (man muss die Tasten nicht genau treffen).
  function zone(clientX, clientY) {
    const x = view.portrait ? clientY : clientX;
    if (x < view.w / 2) return x < view.splitSteer ? 'left' : 'right';
    return x < view.splitPedal ? 'brake' : 'gas';
  }
  function refreshInput() {
    for (const k in held) held[k] = keys[k];
    for (const z of pointers.values()) held[z] = true;
    for (const k in btn) btn[k].classList.toggle('on', held[k]);
    player.input.steer = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    player.input.gas = held.gas ? 1 : 0;
    player.input.brake = held.brake ? 1 : 0;
  }
  const choosing = () => player.pit && player.pit.phase === 'choose';
  // Tippen auf die Reifenwahl während des Boxenstopps
  function pickTyre(e) {
    const lx = view.portrait ? e.clientY : e.clientX, ly = view.portrait ? window.innerWidth - e.clientX : e.clientY;
    const key = Hud.menuHit(canvas.width, lx / view.px, ly / view.px);
    if (key) Pit.choose(player, key);
  }
  const onPointer = e => {
    Sfx.unlock();
    if (e.type === 'pointerdown' && choosing()) pickTyre(e);
    else { pointers.set(e.pointerId, zone(e.clientX, e.clientY)); refreshInput(); }
    e.preventDefault();
  };
  const offPointer = e => { Sfx.unlock(); pointers.delete(e.pointerId); refreshInput(); };
  window.addEventListener('pointerdown', onPointer, { passive: false });
  window.addEventListener('pointermove', e => { if (pointers.has(e.pointerId)) onPointer(e); }, { passive: false });
  window.addEventListener('pointerup', offPointer);
  window.addEventListener('pointercancel', offPointer);
  window.addEventListener('blur', () => { pointers.clear(); for (const k in keys) keys[k] = false; refreshInput(); });
  ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'dblclick'].forEach(t =>
    window.addEventListener(t, e => e.preventDefault(), { passive: false }));

  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
  };
  const onKey = down => e => {
    if (down && choosing() && /^Digit[1-4]$/.test(e.code)) Pit.choose(player, Tyres.ORDER[e.code[5] - 1]);   // Reifenwahl: 1-4
    const k = KEYMAP[e.code];
    if (!k) return;
    Sfx.unlock(); keys[k] = down; refreshInput(); e.preventDefault();
  };
  window.addEventListener('keydown', onKey(true));
  window.addEventListener('keyup', onKey(false));

  // ---------- Tasten zeichnen (Pixel-Art) ----------
  function drawButton(el, w, h, face, icon) {
    el.width = w; el.height = h;
    const c = el.getContext('2d');
    c.fillStyle = '#1b1c24'; c.fillRect(1, 0, w - 2, h); c.fillRect(0, 1, w, h - 2);
    c.fillStyle = face; c.fillRect(1, 1, w - 2, h - 2);
    c.fillStyle = 'rgba(255,255,255,.45)'; c.fillRect(2, 1, w - 4, 1);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(1, h - 3, w - 2, 2);
    c.fillStyle = '#1b1c24';
    icon(c, w, h);
  }
  const arrow = dir => (c, w, h) => {
    const cx = w >> 1, cy = (h >> 1) - 1;
    for (let i = 0; i < 6; i++) c.fillRect(dir < 0 ? cx - 4 + i : cx + 3 - i, cy - i, 1, 2 * i + 1);
  };
  const grip = (c, w, h) => { for (let y = 4; y < h - 5; y += 3) c.fillRect(3, y, w - 6, 1); };
  drawButton(btn.left, 22, 22, '#ececf0', arrow(-1));
  drawButton(btn.right, 22, 22, '#ececf0', arrow(1));
  drawButton(btn.brake, 24, 20, '#e5484d', grip);
  drawButton(btn.gas, 18, 32, '#46b955', grip);

  // ---------- Layout ----------
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    view.portrait = vh > vw;                       // Hochformat: Spiel um 90° drehen
    view.w = view.portrait ? vh : vw;
    view.h = view.portrait ? vw : vh;
    root.style.width = view.w + 'px';
    root.style.height = view.h + 'px';
    root.style.transform = view.portrait ? `translate(${vw}px,0) rotate(90deg)` : '';

    const dpr = window.devicePixelRatio || 1;
    const scale = Math.max(1, Math.round(view.h * dpr / VIEW_H));
    canvas.width = Math.ceil(view.w * dpr / scale);
    canvas.height = Math.ceil(view.h * dpr / scale);
    canvas.style.width = canvas.width * scale / dpr + 'px';
    canvas.style.height = canvas.height * scale / dpr + 'px';
    ctx.imageSmoothingEnabled = false;
    view.px = scale / dpr;                         // CSS-Pixel je Spiel-Pixel

    const u = view.h / 100;
    const place = (el, x, w, h) => {
      el.style.left = x + 'px'; el.style.bottom = 8 * u + 'px';
      el.style.width = w + 'px'; el.style.height = h + 'px';
    };
    place(btn.left, 5 * u, 24 * u, 24 * u);
    place(btn.right, 33 * u, 24 * u, 24 * u);
    place(btn.brake, view.w - 53 * u, 24 * u, 20 * u);
    place(btn.gas, view.w - 25 * u, 20 * u, 35.5 * u);
    view.splitSteer = 31 * u;
    view.splitPedal = view.w - 27 * u;
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  resize();

  // ---------- Kamera + Zeichnen ----------
  const cam = { x: player.x, y: player.y };
  function render(dt) {
    const tx = player.x + player.vx * 0.3, ty = player.y + player.vy * 0.3;
    const k = Math.min(1, 5 * dt);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    const cw = canvas.width, ch = canvas.height;
    const ox = Math.round(cam.x - cw / 2), oy = Math.round(cam.y - ch / 2);   // Auto bleibt mittig

    ctx.fillStyle = '#5d9a43';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(track.base, -ox, -oy);
    ctx.globalAlpha = 0.4;
    ctx.drawImage(marks, -ox, -oy);
    ctx.globalAlpha = 1;
    const F = Sprites.FRAME, N = Sprites.ANGLES;
    for (const pass of ['shadow', 'atlas']) for (const c of cars) {
      const f = ((Math.round(c.a / (2 * Math.PI) * N) % N) + N) % N;
      const o = pass === 'shadow' ? 2 : 0;
      ctx.drawImage(c.gfx[pass], f * F, 0, F, F, Math.round(c.x) - ox - F / 2 + o, Math.round(c.y) - oy - F / 2 + o, F, F);
    }
    ctx.drawImage(track.over, -ox, -oy);
    Hud.draw(ctx, cw, ch, player, performance.now() / 1000);
    root.classList.toggle('pit', !!player.pit);        // Fahrtasten im Boxenstopp ausblenden
  }

  let last = performance.now(), acc = 0, tick = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now; acc += dt;
    while (acc >= DT) {
      for (const c of cars) {
        if (c.pit) {
          Pit.update(c, DT, track);
          if (c !== player && c.pit && c.pit.phase === 'choose') Pit.choose(c, c.tyre);
        } else { stepCar(c); Pit.tryEnter(c, track); }
        layMarks(c);
      }
      collideCars();
      if (++tick % 12 === 0) for (const c of cars) checkOffTrack(c);
      acc -= DT;
    }
    const fwd = player.vx * Math.cos(player.a) + player.vy * Math.sin(player.a);
    const gas = player.pit ? player.pit.phase === 'out' : player.input.gas > 0 && player.fuel > 0;
    Sfx.update({ speed: fwd, max: MAX_SPEED, gas, braking: player.braking,
      slip: player.slip, grass: player.grass, curb: player.curb });
    if (player.hit > 15) Sfx.hit(player.hit / MAX_SPEED);
    for (const c of cars) c.hit = 0;
    render(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.PixelRace = { track, cars, addCar, player, marks, MAX_CARS };
})();
