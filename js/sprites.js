'use strict';
/*
 * Auto-Sprite (10x18 Pixel, Blick nach oben) und vorgerenderte Rotationen.
 * Die Karosseriefarbe ist austauschbar, damit später bis zu 14 Autos
 * dasselbe Sprite in eigener Farbe nutzen können.
 */
const Sprites = (() => {
  const CAR = [
    '..oooooo..',
    '.oYRWWRYo.',
    'oRRRWWRRRo',
    'oRLRWWRLRo',
    'KRLRWWRLRK',
    'KRRRWWRRRK',
    'oRGGGGGGRo',
    'oGGggggGGo',
    'orGRWWRGro',
    'orGRWWRGro',
    'orGRWWRGro',
    'oRGGGGGGRo',
    'oRrGGGGrRo',
    'KRRRWWRRRK',
    'KRLRWWRLRK',
    'oRRRWWRRRo',
    'oTTRWWRTTo',
    '.oooooooo.',
  ];
  const SW = 10, SH = 18;
  const FRAME = 24;        // Kantenlänge eines rotierten Frames
  const ANGLES = 64;       // Anzahl Rotationsschritte

  const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mul = (c, f) => c.map(v => Math.min(255, Math.round(v * f)));

  function palette(body, stripe) {
    const b = rgb(body);
    return {
      o: rgb('#1b1c24'), K: rgb('#0e0e12'),
      R: b, r: mul(b, 0.72), L: mul(b, 1.25).map(v => Math.min(255, v + 30)),
      W: rgb(stripe), G: rgb('#27303c'), g: rgb('#5f7388'),
      Y: rgb('#ffeeb0'), T: rgb('#8a1414'),
    };
  }

  // Liefert { atlas, shadow }: je ein Canvas mit ANGLES Frames nebeneinander.
  // Frame f zeigt das Auto mit Blickrichtung f / ANGLES * 2π (0 = nach rechts).
  function carFrames(body, stripe = '#f5f5f5') {
    const pal = palette(body, stripe);
    const make = () => {
      const c = document.createElement('canvas');
      c.width = FRAME * ANGLES; c.height = FRAME;
      return c;
    };
    const atlas = make(), shadow = make();
    const img = new ImageData(FRAME * ANGLES, FRAME), sh = new ImageData(FRAME * ANGLES, FRAME);
    for (let f = 0; f < ANGLES; f++) {
      const phi = f / ANGLES * 2 * Math.PI + Math.PI / 2, cs = Math.cos(phi), sn = Math.sin(phi);
      for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) {
        const dx = x + 0.5 - FRAME / 2, dy = y + 0.5 - FRAME / 2;
        const u = Math.floor(cs * dx + sn * dy + SW / 2), v = Math.floor(-sn * dx + cs * dy + SH / 2);
        if (u < 0 || v < 0 || u >= SW || v >= SH) continue;
        const col = pal[CAR[v][u]];
        if (!col) continue;
        const p = (y * FRAME * ANGLES + f * FRAME + x) * 4;
        img.data[p] = col[0]; img.data[p + 1] = col[1]; img.data[p + 2] = col[2]; img.data[p + 3] = 255;
        sh.data[p + 3] = 70;
      }
    }
    atlas.getContext('2d').putImageData(img, 0, 0);
    shadow.getContext('2d').putImageData(sh, 0, 0);
    return { atlas, shadow };
  }

  return { carFrames, FRAME, ANGLES };
})();
