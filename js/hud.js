'use strict';
/*
 * Anzeige im Pixel-Look: Tank und Reifen oben links, Reifenwahl und
 * Fortschritt beim Boxenstopp oben in der Mitte. Alles wird direkt in das
 * niedrig aufgelöste Spiel-Canvas gezeichnet.
 */
const Hud = (() => {
  // 3x5-Pixel-Schrift, je Zeichen 5 Zeilen à 3 Pixel
  const FONT = {
    A: '.x.x.xxxxx.xx.x', B: 'xx.x.xxx.x.xxx.', C: '.xxx..x..x...xx', D: 'xx.x.xx.xx.xxx.',
    E: 'xxxx..xx.x..xxx', F: 'xxxx..xx.x..x..', G: '.xxx..x.xx.x.xx', H: 'x.xx.xxxxx.xx.x',
    I: 'xxx.x..x..x.xxx', K: 'x.xx.xxx.x.xx.x', L: 'x..x..x..x..xxx', M: 'x.xxxxxxxx.xx.x',
    N: 'x.xxxxxxxxxxx.x', O: '.x.x.xx.xx.x.x.', P: 'xx.x.xxx.x..x..', R: 'xx.x.xxx.x.xx.x',
    S: '.xxx...x...xxx.', T: 'xxx.x..x..x..x.', U: 'x.xx.xx.xx.xxxx', W: 'x.xx.xxxxxxxx.x',
    X: 'x.xx.x.x.x.xx.x', ' ': '...............',
  };
  const DARK = '#1b1c24', LIGHT = '#f4f4f6', RED = '#e5333a';

  const width = str => str.length * 4 - 1;
  function text(ctx, str, x, y, color) {
    ctx.fillStyle = color;
    for (let i = 0; i < str.length; i++) {
      const g = FONT[str[i]] || FONT[' '];
      for (let p = 0; p < 15; p++) if (g[p] === 'x') ctx.fillRect(x + i * 4 + p % 3, y + ((p / 3) | 0), 1, 1);
    }
  }
  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(20,21,27,.72)';
    ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, 1, h - 2); ctx.fillRect(x + w - 1, y + 1, 1, h - 2);
  }
  function bar(ctx, x, y, w, value, color) {
    ctx.fillStyle = DARK; ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = '#3a3c48'; ctx.fillRect(x + 1, y + 1, w - 2, 3);
    ctx.fillStyle = color; ctx.fillRect(x + 1, y + 1, Math.round((w - 2) * Math.max(0, Math.min(1, value))), 3);
  }
  // Reifen von oben/seitlich: schwarzer Reifen, farbiger Ring der Mischung, graue Felge
  function tyreIcon(ctx, cx, cy, r, color) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y);
      if (d > r + 0.3) continue;
      ctx.fillStyle = d > r * 0.82 ? DARK : d > r * 0.56 ? color : d > r * 0.4 ? DARK : '#9aa0aa';
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }

  // Schaltflächen der Reifenwahl (Canvas-Koordinaten)
  function menuButtons(cw) {
    const w = 42, h = 36, gap = 4, n = Tyres.ORDER.length, x0 = Math.round((cw - (n * w + (n - 1) * gap)) / 2);
    return Tyres.ORDER.map((key, i) => ({ key, x: x0 + i * (w + gap), y: 22, w, h }));
  }
  // Welche Mischung liegt unter dem Punkt (Canvas-Koordinaten)? null = keine
  function menuHit(cw, x, y) {
    const b = menuButtons(cw).find(b => x >= b.x - 2 && x < b.x + b.w + 2 && y >= b.y - 4 && y < b.y + b.h + 6);
    return b ? b.key : null;
  }

  function draw(ctx, cw, ch, car, time) {
    const blink = (time * 3 | 0) % 2 === 0;
    const tyre = Tyres.TYPES[car.tyre], life = 1 - car.wear;

    // Tank + Reifen
    panel(ctx, 4, 4, 68, 21);
    text(ctx, 'FUEL', 8, 8, car.fuel < 0.15 && blink ? RED : LIGHT);
    bar(ctx, 27, 8, 41, car.fuel, car.fuel < 0.15 ? RED : car.fuel < 0.35 ? '#f2c21a' : '#46b955');
    tyreIcon(ctx, 11, 18, 3, tyre.color);
    text(ctx, tyre.label[0], 17, 16, life < 0.15 && blink ? RED : LIGHT);
    bar(ctx, 27, 16, 41, life, life < 0.15 ? RED : tyre.color);

    if (!car.pit) return;
    if (car.pit.phase === 'choose') {
      const title = 'NEUE REIFEN';
      const bs = menuButtons(cw), x0 = bs[0].x - 4, w = bs[bs.length - 1].x + bs[0].w + 4 - x0;
      panel(ctx, x0, 8, w, bs[0].h + 22);
      text(ctx, title, Math.round((cw - width(title)) / 2), 13, LIGHT);
      for (const b of bs) {
        const t = Tyres.TYPES[b.key];
        ctx.fillStyle = DARK; ctx.fillRect(b.x + 1, b.y, b.w - 2, b.h); ctx.fillRect(b.x, b.y + 1, b.w, b.h - 2);
        ctx.fillStyle = '#ececf0'; ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(b.x + 1, b.y + b.h - 3, b.w - 2, 2);
        tyreIcon(ctx, b.x + (b.w >> 1), b.y + 13, 9, t.color);
        text(ctx, t.label, b.x + Math.round((b.w - width(t.label)) / 2), b.y + 26, DARK);
      }
    } else if (car.pit.phase === 'service') {
      const title = 'BOXENSTOPP', w = 76, x0 = Math.round((cw - w) / 2);
      panel(ctx, x0, 8, w, 24);
      text(ctx, title, Math.round((cw - width(title)) / 2), 12, LIGHT);
      bar(ctx, x0 + 6, 22, w - 12, car.pit.t / Pit.SERVICE_TIME, Tyres.TYPES[car.pit.choice].color);
    }
  }

  return { draw, menuHit };
})();
