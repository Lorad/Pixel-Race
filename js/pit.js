'use strict';
/*
 * Boxenstopp. Fährt ein Auto in die Boxeneinfahrt, übernimmt ein Autopilot (car.pit):
 *   in      -> entlang der Gasse bis in die eigene Team-Box
 *   choose  -> wartet auf die Reifenwahl (Pit.choose)
 *   service -> 2,5 s Reifenwechsel, dabei wird vollgetankt
 *   out     -> zurück in die Gasse bis zur Boxenausfahrt, danach fährt wieder der Fahrer
 */
const Pit = (() => {
  const SPEED = 80, ACCEL = 170, DECEL = 280;   // Tempolimit und Beschleunigung in der Gasse
  const SERVICE_TIME = 2.5;

  // Stützpunkte -> glatter Pfad mit Bogenlänge je Punkt
  function makePath(pts) {
    const p = Track.spline(pts, false), end = pts[pts.length - 1];
    p.push({ x: end[0], y: end[1] });
    p[0].s = 0;
    for (let i = 1; i < p.length; i++) p[i].s = p[i - 1].s + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    return { pts: p, len: p[p.length - 1].s, k: 0 };
  }

  // vom Auto über die Gasse in die Box des Teams
  function entryPath(c, pit, i0) {
    const P = pit.path, box = pit.boxes[c.team], pts = [[c.x, c.y]];
    for (let i = i0 + 14; i < P.length && P[i].x > box.x + 50; i += 14) pts.push([P[i].x, P[i].y]);
    pts.push([box.x + 44, pit.laneY], [box.x + 30, pit.laneY + 2], [box.x + 16, box.y - 7], [box.x + 7, box.y - 1], [box.x, box.y]);
    return makePath(pts);
  }
  // aus der Box zurück in die Gasse und bis zur Ausfahrt
  function exitPath(c, pit) {
    const P = pit.path, box = pit.boxes[c.team], end = P[P.length - 1];
    const pts = [[box.x, box.y], [box.x - 8, box.y - 1], [box.x - 18, box.y - 8], [box.x - 32, pit.laneY + 2], [box.x - 46, pit.laneY]];
    for (let i = 0; i < P.length; i += 14)
      if (P[i].x < box.x - 52 && Math.hypot(P[i].x - end.x, P[i].y - end.y) > 12) pts.push([P[i].x, P[i].y]);
    pts.push([end.x, end.y]);
    return makePath(pts);
  }

  function turn(c, target, k) {
    let d = target - c.a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    c.a += d * Math.min(1, k);
  }

  // Auto entlang des Pfads bewegen; true, wenn das Ende erreicht ist
  function follow(c, p, dt, stopAtEnd) {
    const path = p.path, P = path.pts;
    let target = SPEED;
    if (stopAtEnd) target = Math.min(target, Math.sqrt(2 * 110 * (path.len - p.s)) + 6);
    p.v += Math.max(-DECEL * dt, Math.min(ACCEL * dt, target - p.v));
    p.s = Math.min(path.len, p.s + p.v * dt);
    while (path.k < P.length - 2 && P[path.k + 1].s < p.s) path.k++;
    const a = P[path.k], b = P[path.k + 1], seg = b.s - a.s, t = seg > 0 ? (p.s - a.s) / seg : 1;
    c.x = a.x + (b.x - a.x) * t;
    c.y = a.y + (b.y - a.y) * t;
    const ahead = P[Math.min(P.length - 1, path.k + 4)];
    if (Math.hypot(ahead.x - c.x, ahead.y - c.y) > 1) turn(c, Math.atan2(ahead.y - c.y, ahead.x - c.x), 10 * dt);
    c.vx = Math.cos(c.a) * p.v;
    c.vy = Math.sin(c.a) * p.v;
    return p.s >= path.len;
  }

  // Prüft, ob das Auto gerade in die Boxeneinfahrt fährt, und startet dann den Autopiloten
  function tryEnter(c, track) {
    const pit = track.pit, P = pit.path;
    if (c.pit || c.y < P[pit.entryFrom].y - pit.half - 2) return;
    let i0 = -1, best = (pit.half + 1) ** 2;
    for (let i = pit.entryFrom; i <= pit.entryTo; i++) {
      const d = (P[i].x - c.x) ** 2 + (P[i].y - c.y) ** 2;
      if (d < best) { best = d; i0 = i; }
    }
    if (i0 < 0) return;
    // in Fahrtrichtung der Gasse unterwegs?
    const tx = P[i0 + 1].x - P[i0].x, ty = P[i0 + 1].y - P[i0].y, tl = Math.hypot(tx, ty);
    const along = (c.vx * tx + c.vy * ty) / tl;
    if (along < 10) return;
    // und wirklich neben der Hauptfahrbahn (nicht nur weit außen auf der Zielgeraden)?
    const limit = (track.HALF + 3) ** 2;
    for (const s of track.samples) if ((s.x - c.x) ** 2 + (s.y - c.y) ** 2 < limit) return;

    c.pit = { phase: 'in', path: entryPath(c, pit, i0), s: 0, v: Math.max(20, along), t: 0, choice: null, fuel0: 0 };
    c.steer = 0; c.slip = 0; c.skid = c.grass = c.curb = c.braking = false;
  }

  function update(c, dt, track) {
    const p = c.pit;
    if (p.phase === 'in') {
      if (follow(c, p, dt, true)) { p.phase = 'choose'; p.v = 0; }
    } else if (p.phase === 'out') {
      if (follow(c, p, dt, false)) c.pit = null;                 // Ausfahrt erreicht: Fahrer übernimmt
    } else {
      c.vx = c.vy = 0;
      turn(c, Math.PI, 6 * dt);                                  // gerade in der Box ausrichten
      if (p.phase === 'service') {
        p.t += dt;
        c.fuel = p.fuel0 + (1 - p.fuel0) * Math.min(1, p.t / SERVICE_TIME);
        if (p.t >= SERVICE_TIME) {
          c.tyre = p.choice; c.wear = 0; c.fuel = 1;
          p.phase = 'out'; p.path = exitPath(c, track.pit); p.s = 0; p.v = 0;
        }
      }
    }
  }

  // Reifenwahl in der Box; startet den Service
  function choose(c, tyre) {
    const p = c.pit;
    if (!p || p.phase !== 'choose' || !Tyres.TYPES[tyre]) return false;
    p.choice = tyre; p.phase = 'service'; p.t = 0; p.fuel0 = c.fuel;
    return true;
  }

  return { tryEnter, update, choose, SERVICE_TIME };
})();
