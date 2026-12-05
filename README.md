# Pixel Race

Top-Down Pixel-Art-Rennspiel (HTML5 Canvas, ohne Abhängigkeiten).

- `index.html` im Browser öffnen, Handy quer halten
- Links: Lenkung, rechts: Bremse und Gas (Desktop: Pfeiltasten / WASD)
- Bis zu 14 Autos (`PixelRace.addCar(slot)`), aktuell fährt nur der Spieler
- Boxengasse mit 7 Team-Boxen unterhalb der Zielgeraden (7 Teams, je 2 Autos)
- Sounds: Motor- und Reifenaufnahmen siehe `sounds/CREDITS.md`, der Rest wird per WebAudio erzeugt
- Wegen der Sounddateien über einen Webserver öffnen (z. B. `python3 -m http.server`); direkt von der Festplatte läuft das Spiel mit Ersatz-Sounds
