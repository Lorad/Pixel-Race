'use strict';
/*
 * Reifenmischungen, Haftung und Abnutzung.
 * car.tyre = Schlüssel aus TYPES, car.wear = 0 (neu) .. 1 (komplett abgefahren).
 */
const Tyres = (() => {
  const TYPES = {
    //         Haftung (trocken)   Abnutzung    Haftung bei Regen (für das spätere Wetter)
    soft:   { label: 'SOFT',   color: '#e5333a', grip: 1.10, wearRate: 1.6, wetGrip: 0.5 },   // schneller
    medium: { label: 'MEDIUM', color: '#f2c21a', grip: 1.00, wearRate: 1.0, wetGrip: 0.5 },   // ausgewogen
    hard:   { label: 'HARD',   color: '#f1f1f4', grip: 0.93, wearRate: 0.6, wetGrip: 0.5 },   // hält länger
    wet:    { label: 'WET',    color: '#2f7fe0', grip: 0.86, wearRate: 1.8, wetGrip: 1.0 },   // gegen Rutschen bei Regen
  };
  const ORDER = ['soft', 'medium', 'hard', 'wet'];

  // Aktuelle Haftung: Mischung mal Zustand. Abgefahrene Reifen verlieren bis zu 45 %.
  const grip = car => TYPES[car.tyre].grip * (1 - 0.45 * car.wear * car.wear);

  /*
   * Abnutzung pro Sekunde, abhängig von der Fahrweise.
   * s: { r: Tempo 0..1, slip: Quergeschwindigkeit, gas, braking, grass }
   */
  function wearPerSecond(car, s) {
    let w = 0.0008 * s.r;                                         // normales Rollen
    w += 0.0075 * Math.pow(Math.min(1.6, s.slip / 40), 1.5);      // Kurven: je stärker das Auto schiebt, desto mehr
    if (s.gas) w += 0.0012 * (1.3 - s.r);                         // Gas geben, vor allem beim Herausbeschleunigen
    if (s.braking) w += 0.012;                                    // hartes Bremsen
    if (s.grass) w += 0.03 * s.r;                                 // Fahren über Rasen
    return w * TYPES[car.tyre].wearRate;
  }

  return { TYPES, ORDER, grip, wearPerSecond };
})();
