// Kopiert Oberfläche und Symbol neben das kompilierte JavaScript (tsc kopiert nur .ts-Dateien).
import { cpSync, mkdirSync } from "node:fs";

const out = "dist/renderer";
mkdirSync(out, { recursive: true });
cpSync("src/renderer/index.html", `${out}/index.html`);
cpSync("src/renderer/style.css", `${out}/style.css`);
