'use strict';
/*
 * Sounds per WebAudio.
 *  - Motor: echte Motoraufnahme als Loop, Tonhöhe/Lautstärke/Klang folgen Drehzahl und Gas
 *  - Reifen: echter Quietsch-Loop für Kurven und Bremsen
 *  - Curbs, Gras, Aufprall, Zurücksetzen: synthetisch erzeugt
 * Quellen der Aufnahmen: sounds/CREDITS.md
 * Browser erlauben Ton erst nach einer Eingabe -> unlock() bei jedem Tastendruck/Touch.
 */
const Sfx = (() => {
  const FILES = { engine: 'sounds/engine.wav', squeal: 'sounds/squeal.wav' };
  const GEARS = [0, 0.18, 0.4, 0.68, 1];        // Schaltpunkte als Anteil der Höchstgeschwindigkeit
  const clamp01 = v => Math.max(0, Math.min(1, v));

  let ac = null, master, noise;
  let engine = null, squeal = null;             // { gain, filter?, pitch(v) }
  let curbGain, curbLfo, grassGain;
  let lastHit = 0;

  const node = (make, props) => Object.assign(make, props);
  const set = (param, v, tc) => param.setTargetAtTime(v, ac.currentTime, tc);

  function noiseSource() {
    const src = ac.createBufferSource();
    src.buffer = noise; src.loop = true;
    src.start(0, Math.random());
    return src;
  }
  function filter(type, freq, q) {
    const f = ac.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q || 0.7;
    return f;
  }
  function gain(v) { const g = ac.createGain(); g.gain.value = v; return g; }
  function osc(type, freq) {
    const o = ac.createOscillator();
    o.type = type; o.frequency.value = freq; o.start();
    return o;
  }
  // LFO, der die Lautstärke von "target" zwischen (1 - depth) und 1 schwanken lässt
  function tremolo(target, type, freq, depth) {
    target.gain.value = 1 - depth / 2;
    const lfo = osc(type, freq);
    lfo.connect(gain(depth / 2)).connect(target.gain);
    return lfo;
  }

  async function loadBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url);
    return await ac.decodeAudioData(await res.arrayBuffer());
  }

  // Motor: Aufnahme (Leerlauf bei Rate 1) oder, falls die Datei fehlt, Oszillatoren
  function buildEngine(buffer) {
    const lp = filter('lowpass', 1500, 0.8), out = gain(0);
    lp.connect(out).connect(master);
    if (buffer) {
      const src = ac.createBufferSource();
      src.buffer = buffer; src.loop = true;
      src.connect(lp); src.start();
      return { gain: out, filter: lp, pitch: v => set(src.playbackRate, v, 0.07) };
    }
    const a = osc('sawtooth', 43), b = osc('square', 21.5), mix = gain(0.35);
    a.connect(mix); b.connect(mix); mix.connect(lp);
    return { gain: out, filter: lp, pitch: v => { set(a.frequency, 43 * v, 0.07); set(b.frequency, 21.5 * v, 0.07); } };
  }
  // Reifenquietschen: Aufnahme oder schmalbandiges Rauschen
  function buildSqueal(buffer) {
    const out = gain(0);
    out.connect(master);
    if (buffer) {
      const src = ac.createBufferSource();
      src.buffer = buffer; src.loop = true;
      src.connect(out); src.start();
      return { gain: out, pitch: v => set(src.playbackRate, v, 0.08) };
    }
    const bp = filter('bandpass', 1900, 6);
    noiseSource().connect(bp).connect(out);
    return { gain: out, pitch: v => set(bp.frequency, 1900 * v, 0.08) };
  }

  function create() {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ac.createDynamicsCompressor();
    master = gain(0.9);
    master.connect(comp).connect(ac.destination);

    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Curbs: tiefes Rattern im Takt der rot-weißen Streifen
    const curbAm = gain(1);
    curbGain = gain(0);
    noiseSource().connect(filter('lowpass', 300)).connect(gain(3)).connect(curbAm);
    osc('triangle', 72).connect(gain(0.9)).connect(curbAm);
    curbLfo = tremolo(curbAm, 'square', 20, 1);
    curbAm.connect(curbGain).connect(master);

    // Gras: dumpfes Rumpeln + Rascheln, leicht unruhig
    const grassAm = gain(1);
    grassGain = gain(0);
    noiseSource().connect(filter('bandpass', 700, 0.6)).connect(gain(1.2)).connect(grassAm);
    noiseSource().connect(filter('lowpass', 140)).connect(gain(5)).connect(grassAm);
    tremolo(grassAm, 'sine', 9, 0.45);
    grassAm.connect(grassGain).connect(master);

    Promise.allSettled([loadBuffer(FILES.engine), loadBuffer(FILES.squeal)]).then(([e, s]) => {
      engine = buildEngine(e.status === 'fulfilled' ? e.value : null);
      squeal = buildSqueal(s.status === 'fulfilled' ? s.value : null);
    });
  }

  function unlock() {
    try {
      if (!ac) create();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
  }
  const ready = () => ac && ac.state === 'running';

  /*
   * Dauertöne an den Fahrzustand anpassen (jeden Frame aufrufen).
   * s: { speed, max, gas, braking, slip, grass, curb }
   */
  function update(s) {
    if (!ready()) return;
    const v = Math.abs(s.speed), r = clamp01(v / s.max);

    if (engine) {
      let gear = 0;
      while (gear < 3 && r >= GEARS[gear + 1]) gear++;
      const rpm = (r - GEARS[gear]) / (GEARS[gear + 1] - GEARS[gear]);     // 0..1 im aktuellen Gang
      engine.pitch((1 + gear * 0.2 + rpm * 1.15) * (s.gas ? 1 : 0.96));
      // Gas: laut und offen; Gas weg: leiser und dumpfer; Stand: Leerlauf
      set(engine.gain.gain, s.gas ? 0.42 : 0.22 + r * 0.08, 0.08);
      set(engine.filter.frequency, s.gas ? 9000 : 1300 + r * 1700, 0.1);
    }
    if (squeal) {
      const corner = clamp01((s.slip - 20) / 35);
      const brake = s.braking ? clamp01((v - 20) / 60) * 0.9 : 0;
      const amount = s.grass ? 0 : Math.max(corner, brake);
      set(squeal.gain.gain, amount * 0.9, 0.05);
      squeal.pitch(brake > corner ? 0.88 : 0.95 + corner * 0.2);          // Bremsen klingt tiefer
    }
    set(curbGain.gain, s.curb ? clamp01(v / 50) * 0.5 : 0, 0.03);
    set(curbLfo.frequency, Math.max(5, v / 5), 0.03);                      // Streifen sind 5 Pixel lang
    set(grassGain.gain, s.grass ? clamp01(v / 70) * 0.45 : 0, 0.08);
  }

  // Aufprall, strength 0..1: dumpfer Schlag + kurzes Krachen
  function hit(strength) {
    if (!ready() || ac.currentTime - lastHit < 0.12) return;
    const t = lastHit = ac.currentTime, vol = 0.3 + 0.6 * clamp01(strength);
    const thud = ac.createOscillator(), tg = gain(0);
    thud.frequency.setValueAtTime(130, t);
    thud.frequency.exponentialRampToValueAtTime(45, t + 0.16);
    tg.gain.setValueAtTime(vol, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    thud.connect(tg).connect(master);
    thud.start(t); thud.stop(t + 0.25);

    const src = ac.createBufferSource(), ng = gain(0);
    src.buffer = noise;
    ng.gain.setValueAtTime(vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(filter('lowpass', 1800)).connect(ng).connect(master);
    src.start(t, Math.random(), 0.16);
  }

  // Zurücksetzen auf die Strecke
  function reset() {
    if (!ready()) return;
    const t = ac.currentTime, o = ac.createOscillator(), g = gain(0);
    o.type = 'square';
    o.frequency.setValueAtTime(700, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.28);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.32);
  }

  document.addEventListener('visibilitychange', () => {
    if (!ac) return;
    if (document.hidden) ac.suspend().catch(() => {}); else ac.resume().catch(() => {});
  });

  return { unlock, update, hit, reset, get state() { return ac ? ac.state : 'none'; } };
})();
