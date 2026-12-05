'use strict';
/*
 * Sounds, komplett per WebAudio erzeugt (keine Audiodateien):
 * Motor, Reifenquietschen, Gras, Aufprall und Zurücksetzen.
 * Browser erlauben Ton erst nach einer Eingabe -> unlock() bei jedem Tastendruck/Touch.
 */
const Sfx = (() => {
  let ac = null, master, noise;
  let engA, engB, engFilter, engGain, skidGain, grassGain;
  let lastHit = 0;

  function loop(buffer, filterType, freq, q) {
    const src = ac.createBufferSource(), filter = ac.createBiquadFilter(), gain = ac.createGain();
    src.buffer = buffer; src.loop = true;
    filter.type = filterType; filter.frequency.value = freq; filter.Q.value = q;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(master);
    src.start();
    return gain;
  }

  function create() {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain();
    master.gain.value = 0.7;
    master.connect(ac.destination);

    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Motor: Sägezahn + Rechteck eine Oktave tiefer, durch Tiefpass
    engA = ac.createOscillator(); engA.type = 'sawtooth';
    engB = ac.createOscillator(); engB.type = 'square';
    engFilter = ac.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.Q.value = 2;
    engGain = ac.createGain(); engGain.gain.value = 0;
    const subGain = ac.createGain(); subGain.gain.value = 0.6;
    engA.connect(engFilter); engB.connect(subGain).connect(engFilter);
    engFilter.connect(engGain).connect(master);
    engA.start(); engB.start();

    skidGain = loop(noise, 'bandpass', 1900, 6);
    grassGain = loop(noise, 'lowpass', 320, 0.7);
  }

  function unlock() {
    try {
      if (!ac) create();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
  }
  const ready = () => ac && ac.state === 'running';

  // Dauertöne an den Fahrzustand anpassen (jeden Frame aufrufen)
  function update(speed, maxSpeed, gas, slip, grass) {
    if (!ready()) return;
    const t = ac.currentTime, r = Math.min(1, Math.abs(speed) / maxSpeed);
    const gear = Math.min(3, Math.floor(r * 4)), rpm = r * 4 - gear;      // 4 "Gänge"
    const f = 52 + rpm * 62 + gear * 13;
    engA.frequency.setTargetAtTime(f, t, 0.04);
    engB.frequency.setTargetAtTime(f / 2, t, 0.04);
    engFilter.frequency.setTargetAtTime(380 + r * 1100 + (gas ? 500 : 0), t, 0.06);
    engGain.gain.setTargetAtTime(0.07 + (gas ? 0.08 : 0) + r * 0.04, t, 0.06);
    skidGain.gain.setTargetAtTime(grass ? 0 : Math.max(0, Math.min(1, (slip - 30) / 40)) * 0.22, t, 0.05);
    grassGain.gain.setTargetAtTime(grass ? Math.min(1, Math.abs(speed) / 60) * 0.3 : 0, t, 0.08);
  }

  // Aufprall, strength 0..1
  function hit(strength) {
    if (!ready() || ac.currentTime - lastHit < 0.12) return;
    lastHit = ac.currentTime;
    const t = ac.currentTime, src = ac.createBufferSource(), filter = ac.createBiquadFilter(), gain = ac.createGain();
    src.buffer = noise;
    filter.type = 'lowpass'; filter.frequency.value = 700;
    gain.gain.setValueAtTime(0.25 + 0.55 * Math.min(1, strength), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(filter).connect(gain).connect(master);
    src.start(t, Math.random() * 0.5, 0.2);
  }

  // Zurücksetzen auf die Strecke
  function reset() {
    if (!ready()) return;
    const t = ac.currentTime, osc = ac.createOscillator(), gain = ac.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(700, t);
    osc.frequency.exponentialRampToValueAtTime(180, t + 0.28);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain).connect(master);
    osc.start(t); osc.stop(t + 0.32);
  }

  document.addEventListener('visibilitychange', () => {
    if (!ac) return;
    if (document.hidden) ac.suspend().catch(() => {}); else ac.resume().catch(() => {});
  });

  return { unlock, update, hit, reset, get state() { return ac ? ac.state : 'none'; } };
})();
