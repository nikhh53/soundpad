# Regeln für KI-Unterstützung in Soundpad

Privates Projekt von Nik, nicht Teil von NQ Development. Es gelten dieselben Arbeitsregeln wie in `NQDevelopment/nq_bot`:

- Entwicklung nur im Repository, Änderungen per Pull Request gegen `main`.
- Nach Änderungen mindestens `npm run check` und `npm test` ausführen.
- Keine neuen Abhängigkeiten und keine laufenden Kosten ohne Absprache.
- Neue Funktionen erst planen und zeigen, bauen nach Niks Ok.

Eigene Regeln:

- Windows-Programm in Electron mit TypeScript, ohne Frameworks. Kein Eingriff in fremde Programme: Hotkeys nur über `globalShortcut`, kein Speicherzugriff, keine Injection, kein Mitlesen von Tasten.
- Rechte, Pfade und Dateien prüft der Hauptprozess (`src/main`), die Oberfläche bekommt nur die Funktionen aus `preload.ts`. Texte aus Dateinamen nie als HTML einfügen (`textContent`).
- Sounds werden in den App-Ordner kopiert und nach dem Schema `<16 Hex>.<endung>` benannt. Gelöscht wird nur, was diesem Schema entspricht, nie das Original des Nutzers.
- Alles lokal: keine Cloud, keine Telemetrie, kein Login.
- Texte auf Deutsch. Design: dunkel, farbige Pads, Farben und Schriften in `src/renderer/style.css`.
- Windows-Funktionen (globale Hotkeys im Spiel, Ausgabe über VB-Cable) sind unter Linux nicht testbar: im PR sagen, was auf Windows geprüft werden muss.
