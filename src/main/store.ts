// Reine Logik ohne Electron: Datenmodell, Prüfung und Tastenkürzel. Dateizugriff liegt in main.ts.
import type { Pad, PadColor, State } from "../shared/types.js";

export const MAX_PADS = 30;
export const MAX_SOUND_BYTES = 20 * 1024 * 1024;
export const SOUND_EXTENSIONS = [".mp3", ".wav", ".ogg", ".m4a", ".flac"];
export const COLORS: PadColor[] = ["red", "yellow", "teal", "blue", "green"];
export const DEFAULT_STOP_HOTKEY = "num0";

const MODIFIERS = ["Control", "Alt", "Shift"] as const;
// Diese Tasten dürfen allein stehen: Zehnerblock und F-Tasten stören beim Tippen nicht.
const STANDALONE = /^(num[0-9]|numdec|numadd|numsub|nummult|numdiv|F([1-9]|1\d|2[0-4]))$/;
const NEEDS_MODIFIER = /^([A-Z0-9]|Space|Enter|Tab|Home|End|PageUp|PageDown|Insert|Delete|Up|Down|Left|Right)$/;

export function emptyState(): State {
  return { pads: [], volume: 0.8, outputDeviceId: "", monitorDeviceId: "", stopHotkey: DEFAULT_STOP_HOTKEY };
}

// Gibt die bereinigte Schreibweise zurück ("" = kein Kürzel) oder wirft mit einer verständlichen Meldung.
export function normalizeHotkey(input: string): string {
  const parts = input.split("+").map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? "";
  if (!key) return "";
  const mods = new Set(parts);
  for (const m of mods) if (!(MODIFIERS as readonly string[]).includes(m)) throw new Error(`Unbekannte Taste: ${m}`);
  const sorted = MODIFIERS.filter((m) => mods.has(m));
  if (STANDALONE.test(key)) return [...sorted, key].join("+");
  if (!NEEDS_MODIFIER.test(key)) throw new Error("Diese Taste ist als Kürzel nicht erlaubt.");
  if (!mods.has("Control") && !mods.has("Alt")) throw new Error("Normale Tasten brauchen Strg oder Alt, sonst stören sie beim Tippen im Spiel.");
  return [...sorted, key].join("+");
}

export function describeHotkey(accelerator: string): string {
  if (!accelerator) return "";
  return accelerator
    .replace("Control", "Strg")
    .replace(/(^|\+)num(dec|add|sub|mult|div)$/, (_m, p, k: string) => `${p}Num ${{ dec: ",", add: "+", sub: "-", mult: "*", div: "/" }[k]}`)
    .replace(/(^|\+)num(\d)$/, "$1Num $2");
}

export function cleanName(input: string): string {
  const name = input.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) throw new Error("Der Name darf nicht leer sein.");
  return name;
}

// Name für ein neues Pad aus dem Dateinamen: ohne Endung, Trenner zu Leerzeichen.
export function nameFromFile(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? "";
  const stem = base.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ");
  return cleanName(stem || "Sound");
}

export function soundExtension(path: string): string | null {
  const m = /\.[A-Za-z0-9]+$/.exec(path);
  const ext = m ? m[0].toLowerCase() : "";
  return SOUND_EXTENSIONS.includes(ext) ? ext : null;
}

// Dateiname, den die App selbst vergibt. Gelöscht wird nur, was diesem Schema entspricht.
export function isOwnSoundFile(file: string): boolean {
  return /^[a-f0-9]{16}\.(mp3|wav|ogg|m4a|flac)$/.test(file);
}

// Welches andere Pad (oder "stop") belegt dieses Kürzel schon?
export function findConflict(state: State, ownerId: string, hotkey: string): string | null {
  if (!hotkey) return null;
  if (ownerId !== "stop" && state.stopHotkey === hotkey) return "stop";
  for (const pad of state.pads) if (pad.id !== ownerId && pad.hotkey === hotkey) return pad.id;
  return null;
}

function isColor(v: unknown): v is PadColor {
  return typeof v === "string" && (COLORS as string[]).includes(v);
}

// Liest gespeicherte Daten defensiv: kaputte Einträge fallen weg statt die App zu stoppen.
export function sanitizeState(raw: unknown): State {
  const state = emptyState();
  if (typeof raw !== "object" || raw === null) return state;
  const r = raw as Record<string, unknown>;
  if (typeof r.volume === "number" && r.volume >= 0 && r.volume <= 1) state.volume = r.volume;
  if (typeof r.outputDeviceId === "string") state.outputDeviceId = r.outputDeviceId.slice(0, 300);
  if (typeof r.monitorDeviceId === "string") state.monitorDeviceId = r.monitorDeviceId.slice(0, 300);
  try {
    if (typeof r.stopHotkey === "string") state.stopHotkey = normalizeHotkey(r.stopHotkey);
  } catch {
    state.stopHotkey = DEFAULT_STOP_HOTKEY;
  }
  if (Array.isArray(r.pads)) {
    const ids = new Set<string>();
    for (const item of r.pads.slice(0, MAX_PADS)) {
      if (typeof item !== "object" || item === null) continue;
      const p = item as Record<string, unknown>;
      if (typeof p.id !== "string" || !/^[a-f0-9]{16}$/.test(p.id) || ids.has(p.id)) continue;
      if (typeof p.file !== "string" || !isOwnSoundFile(p.file) || !p.file.startsWith(p.id)) continue;
      let name: string;
      try {
        name = cleanName(String(p.name ?? ""));
      } catch {
        continue;
      }
      let hotkey = "";
      try {
        hotkey = normalizeHotkey(String(p.hotkey ?? ""));
      } catch {
        // Ungültiges Kürzel: Pad bleibt, nur ohne Kürzel.
      }
      if (findConflict(state, p.id, hotkey)) hotkey = "";
      let volume = 1;
      let trim = { start: 0, end: 0 };
      try {
        if (p.volume !== undefined) volume = validateVolume(Number(p.volume));
      } catch {
        // Ungültige Lautstärke: Standard.
      }
      try {
        trim = validateTrim(Number(p.start ?? 0), Number(p.end ?? 0));
      } catch {
        // Ungültiger Schnitt: ganzer Sound.
      }
      ids.add(p.id);
      state.pads.push({ id: p.id, name, file: p.file, hotkey, color: isColor(p.color) ? p.color : COLORS[state.pads.length % COLORS.length]!, volume, ...trim });
    }
  }
  return state;
}

// Schnitt prüfen: Start >= 0, Ende 0 (= bis zum Ende) oder mindestens 0,05 s nach dem Start.
export const MIN_CLIP_SECONDS = 0.05;
export function validateTrim(start: number, end: number): { start: number; end: number } {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0) throw new Error("Ungültiger Schnitt.");
  if (end > 0 && end < start + MIN_CLIP_SECONDS) throw new Error("Das Ende muss nach dem Start liegen.");
  return { start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000 };
}

export function validateVolume(volume: number): number {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error("Ungültige Lautstärke.");
  return volume;
}

export function nextColor(pads: Pad[]): PadColor {
  return COLORS[pads.length % COLORS.length]!;
}
