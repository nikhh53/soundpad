import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, session, Tray } from "electron";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Pad, PadColor, Result, Snapshot, State } from "../shared/types.js";
import {
  cleanName, COLORS, emptyState, findConflict, isOwnSoundFile, MAX_PADS, MAX_SOUND_BYTES, nameFromFile, nextColor,
  normalizeHotkey, sanitizeState, SOUND_EXTENSIONS, soundExtension, validateTrim, validateVolume,
} from "./store.js";

const dataDir = app.getPath("userData");
const soundDir = join(dataDir, "sounds");
const stateFile = join(dataDir, "state.json");

let state: State = emptyState();
let failedHotkeys: string[] = [];
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function loadState(): void {
  try {
    state = sanitizeState(JSON.parse(readFileSync(stateFile, "utf8")));
  } catch {
    state = emptyState();
  }
}

function saveState(): void {
  mkdirSync(dataDir, { recursive: true });
  const tmp = `${stateFile}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, stateFile);
}

function snapshot(): Snapshot {
  return { state, failedHotkeys };
}

function send(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// Meldet alle Kürzel neu an. Fehlgeschlagene (von einem anderen Programm belegt) merkt sich die Oberfläche.
function registerHotkeys(): void {
  globalShortcut.unregisterAll();
  failedHotkeys = [];
  const bind = (owner: string, accelerator: string, action: () => void): void => {
    if (!accelerator) return;
    let ok = false;
    try {
      ok = globalShortcut.register(accelerator, action);
    } catch {
      ok = false;
    }
    if (!ok) failedHotkeys.push(owner);
  };
  bind("stop", state.stopHotkey, () => send("stop-all"));
  for (const pad of state.pads) bind(pad.id, pad.hotkey, () => send("play", pad.id));
}

function commit(): Result<Snapshot> {
  saveState();
  registerHotkeys();
  const snap = snapshot();
  send("snapshot", snap);
  return { ok: true, value: snap };
}

function fail(error: unknown): Result<Snapshot> {
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

function addSoundFiles(paths: string[]): string[] {
  const problems: string[] = [];
  mkdirSync(soundDir, { recursive: true });
  for (const source of paths) {
    const shown = source.split(/[\\/]/).pop() ?? source;
    try {
      if (state.pads.length >= MAX_PADS) throw new Error(`Mehr als ${MAX_PADS} Pads gehen nicht.`);
      const ext = soundExtension(source);
      if (!ext) throw new Error(`Dateityp nicht unterstützt (erlaubt: ${SOUND_EXTENSIONS.join(", ")}).`);
      if (!statSync(source).isFile()) throw new Error("Keine Datei.");
      if (statSync(source).size > MAX_SOUND_BYTES) throw new Error("Größer als 20 MB.");
      const id = randomBytes(8).toString("hex");
      const file = `${id}${ext}`;
      copyFileSync(source, join(soundDir, file));
      const pad: Pad = { id, name: nameFromFile(source), file, hotkey: "", color: nextColor(state.pads), volume: 1, start: 0, end: 0 };
      state.pads.push(pad);
    } catch (err) {
      problems.push(`${shown}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return problems;
}

function addResult(problems: string[]): Result<Snapshot> {
  const res = commit();
  if (problems.length > 0) res.error = problems.join("\n");
  return res;
}

function removeSoundFile(file: string): void {
  if (!isOwnSoundFile(file)) return;
  try {
    unlinkSync(join(soundDir, file));
  } catch {
    // Datei schon weg, nichts zu tun.
  }
}

function setupIpc(): void {
  ipcMain.handle("snapshot:get", () => snapshot());

  ipcMain.handle("sounds:add", (_e, paths: unknown): Result<Snapshot> => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string")) return fail("Ungültige Dateiliste.");
    return addResult(addSoundFiles(paths));
  });

  ipcMain.handle("sounds:pick", async (): Promise<Result<Snapshot>> => {
    if (!win) return fail("Kein Fenster.");
    const picked = await dialog.showOpenDialog(win, {
      title: "Sounds auswählen",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Audio", extensions: SOUND_EXTENSIONS.map((e) => e.slice(1)) }],
    });
    if (picked.canceled) return { ok: true, value: snapshot() };
    return addResult(addSoundFiles(picked.filePaths));
  });

  ipcMain.handle("pad:update", (_e, id: unknown, patch: unknown): Result<Snapshot> => {
    try {
      const pad = state.pads.find((p) => p.id === id);
      if (!pad || typeof patch !== "object" || patch === null) return fail("Pad nicht gefunden.");
      const p = patch as { name?: unknown; hotkey?: unknown; color?: unknown; volume?: unknown; start?: unknown; end?: unknown };
      if (typeof p.name === "string") pad.name = cleanName(p.name);
      if (typeof p.color === "string" && (COLORS as string[]).includes(p.color)) pad.color = p.color as PadColor;
      if (typeof p.volume === "number") pad.volume = validateVolume(p.volume);
      if (typeof p.start === "number" || typeof p.end === "number") {
        const trim = validateTrim(typeof p.start === "number" ? p.start : pad.start, typeof p.end === "number" ? p.end : pad.end);
        pad.start = trim.start;
        pad.end = trim.end;
      }
      if (typeof p.hotkey === "string") {
        const hotkey = normalizeHotkey(p.hotkey);
        const other = findConflict(state, pad.id, hotkey);
        if (other) throw new Error(`Dieses Kürzel gehört schon zu „${other === "stop" ? "Alles stoppen" : state.pads.find((x) => x.id === other)?.name}“.`);
        pad.hotkey = hotkey;
      }
      return commit();
    } catch (err) {
      loadStateKeepFiles();
      return fail(err);
    }
  });

  ipcMain.handle("pad:remove", (_e, id: unknown): Result<Snapshot> => {
    const pad = state.pads.find((p) => p.id === id);
    if (!pad) return fail("Pad nicht gefunden.");
    state.pads = state.pads.filter((p) => p !== pad);
    removeSoundFile(pad.file);
    return commit();
  });

  ipcMain.handle("settings:set", (_e, patch: unknown): Result<Snapshot> => {
    try {
      if (typeof patch !== "object" || patch === null) return fail("Ungültige Einstellung.");
      const p = patch as { volume?: unknown; outputDeviceId?: unknown; monitorDeviceId?: unknown; stopHotkey?: unknown };
      if (typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1) state.volume = p.volume;
      if (typeof p.outputDeviceId === "string") state.outputDeviceId = p.outputDeviceId.slice(0, 300);
      if (typeof p.monitorDeviceId === "string") state.monitorDeviceId = p.monitorDeviceId.slice(0, 300);
      if (typeof p.stopHotkey === "string") {
        const hotkey = normalizeHotkey(p.stopHotkey);
        if (findConflict(state, "stop", hotkey)) throw new Error("Dieses Kürzel gehört schon zu einem Pad.");
        state.stopHotkey = hotkey;
      }
      return commit();
    } catch (err) {
      loadStateKeepFiles();
      return fail(err);
    }
  });

  ipcMain.handle("sound:read", (_e, id: unknown): Buffer | null => {
    const pad = state.pads.find((p) => p.id === id);
    if (!pad) return null;
    try {
      return readFileSync(join(soundDir, pad.file));
    } catch {
      return null;
    }
  });
}

// Nach einem Fehler beim Ändern den gespeicherten Stand wieder laden, damit nichts halb geändert bleibt.
function loadStateKeepFiles(): void {
  loadState();
}

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: "#0a0c10",
    title: "Soundpad",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Auch im Hintergrund soll der Ton ohne Verzögerung starten.
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(join(__dirname, "..", "renderer", "index.html"));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  // Schließen schickt die App in den Tray, damit die Kürzel weiter gelten.
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
  });
}

function createTray(): void {
  const icon = join(__dirname, "..", "..", "assets", "icon.png");
  tray = new Tray(existsSync(icon) ? nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }) : nativeImage.createEmpty());
  tray.setToolTip("Soundpad");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Öffnen", click: showWindow },
    { label: "Alles stoppen", click: () => send("stop-all") },
    { type: "separator" },
    { label: "Beenden", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showWindow);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.whenReady().then(() => {
    // Nur für das Auslesen der Gerätenamen (Ausgabe-Auswahl); es wird nichts aufgenommen.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "media"));
    loadState();
    setupIpc();
    createWindow();
    createTray();
    registerHotkeys();
  });
  app.on("before-quit", () => { quitting = true; });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => { /* bleibt im Tray */ });
}
