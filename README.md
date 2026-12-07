# Soundpad

Sounds per Tastenkürzel abspielen, auch während ein Spiel im Vordergrund läuft. Windows, Electron, alles lokal.

- Pads mit Sounds (mp3, wav, ogg, m4a, flac bis 20 MB), per Drag und Drop oder Dialog hinzufügen.
- Globale Tastenkürzel (Zehnerblock, F-Tasten, oder Strg/Alt + Taste), ein Stopp-Kürzel für alles (Standard: Num 0).
- Ausgabegerät wählbar, z. B. ein virtuelles Kabel wie VB-Cable, das in Discord als Mikrofon eingestellt wird.
- Läuft im Tray weiter, wenn das Fenster geschlossen wird.

Zehnerblock-Kürzel gehen nur bei eingeschaltetem Num-Lock.

## Entwicklung

    npm install
    npm run check
    npm test
    npm start          # startet die App
    npm run package    # portable .exe in release/

Daten liegen in `%APPDATA%/soundpad` (`state.json` und `sounds/`).
