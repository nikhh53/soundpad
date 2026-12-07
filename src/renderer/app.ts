// Klassisches Skript (kein Modul), damit es ohne Umwege über file:// lädt. Typen kommen per import().
type Pad = import("../shared/types.js").Pad;
type PadColor = import("../shared/types.js").PadColor;
type Result<T = undefined> = import("../shared/types.js").Result<T>;
type Snapshot = import("../shared/types.js").Snapshot;
type SoundpadApi = import("../shared/types.js").SoundpadApi;

interface Window { soundpad: SoundpadApi }
// Chromium kennt setSinkId am AudioContext, die DOM-Typen noch nicht.
interface AudioContext { setSinkId(sinkId: string): Promise<void> }

const api = window.soundpad;
const COLORS: PadColor[] = ["red", "yellow", "teal", "blue", "green"];

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} fehlt`);
  return el as T;
};

let snap: Snapshot;
const buffers = new Map<string, AudioBuffer>();
const active = new Map<string, Set<AudioBufferSourceNode>>();
// Zwei Ausgänge: der Hauptausgang (z. B. virtuelles Kabel für Discord) und optional die eigenen Kopfhörer.
interface Out { ctx: AudioContext; master: GainNode }
let main: Out | null = null;
let monitor: Out | null = null;

// ---------- Anzeige-Hilfen ----------

function describeHotkey(accelerator: string): string {
  if (!accelerator) return "";
  const sym: Record<string, string> = { dec: ",", add: "+", sub: "-", mult: "*", div: "/" };
  return accelerator
    .replace("Control", "Strg")
    .replace(/(^|\+)num(dec|add|sub|mult|div)$/, (_m, p: string, k: string) => `${p}Num ${sym[k]}`)
    .replace(/(^|\+)num(\d)$/, "$1Num $2")
    .replace(/\+/g, " + ");
}

// Tastendruck → Electron-Schreibweise. Zehnerblock wird von der normalen Zahlenreihe unterschieden.
function eventToAccelerator(e: KeyboardEvent): string | null {
  const numpad: Record<string, string> = { NumpadDecimal: "numdec", NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv" };
  let key: string | null = null;
  if (/^Numpad\d$/.test(e.code)) key = `num${e.code.slice(6)}`;
  else if (numpad[e.code]) key = numpad[e.code]!;
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F\d{1,2}$/.test(e.code)) key = e.code;
  else {
    const named: Record<string, string> = { Space: "Space", Enter: "Enter", Tab: "Tab", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert", Delete: "Delete", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
    key = named[e.code] ?? null;
  }
  if (!key) return null;
  const mods = [e.ctrlKey ? "Control" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : ""].filter(Boolean);
  return [...mods, key].join("+");
}

function showError(message: string | undefined): void {
  const box = $("notice");
  box.hidden = !message;
  box.textContent = message ?? "";
}

function apply(res: Result<Snapshot>): boolean {
  showError(res.error);
  if (res.value) {
    snap = res.value;
    render();
  }
  return res.ok;
}

// ---------- Ton ----------

async function makeOut(deviceId: string): Promise<Out> {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = snap.state.volume;
  master.connect(ctx.destination);
  if (deviceId) {
    try {
      await ctx.setSinkId(deviceId);
    } catch {
      showError("Ein Ausgabegerät lässt sich nicht verwenden. Es wird die Standard-Ausgabe genommen.");
    }
  }
  if (ctx.state === "suspended") await ctx.resume();
  return { ctx, master };
}

async function ensureAudio(): Promise<Out> {
  if (!main) main = await makeOut(snap.state.outputDeviceId);
  if (main.ctx.state === "suspended") await main.ctx.resume();
  if (snap.state.monitorDeviceId && !monitor) monitor = await makeOut(snap.state.monitorDeviceId);
  return main;
}

// Ausgang neu aufbauen, wenn ein Gerät gewechselt wurde.
async function resetOuts(): Promise<void> {
  stopAll();
  await main?.ctx.close();
  await monitor?.ctx.close();
  main = null;
  monitor = null;
}

async function getBuffer(c: AudioContext, id: string): Promise<AudioBuffer | null> {
  const cached = buffers.get(id);
  if (cached) return cached;
  const data = await api.readSound(id);
  if (!data) return null;
  try {
    const buffer = await c.decodeAudioData(data);
    buffers.set(id, buffer);
    return buffer;
  } catch {
    showError("Diese Datei lässt sich nicht abspielen.");
    return null;
  }
}

function setHit(id: string, on: boolean): void {
  document.querySelector(`[data-pad="${id}"]`)?.classList.toggle("hit", on);
}

interface Clip { volume: number; start: number; end: number }

async function play(id: string, clip?: Clip): Promise<void> {
  const out = await ensureAudio();
  const buffer = await getBuffer(out.ctx, id);
  const pad = snap.state.pads.find((p) => p.id === id);
  const use = clip ?? pad;
  if (!buffer || !use) return;
  const length = use.end > 0 ? Math.min(use.end, buffer.duration) - use.start : undefined;
  if (length !== undefined && length <= 0) return;
  let set = active.get(id);
  if (!set) active.set(id, (set = new Set()));
  const sources = set;
  setHit(id, true);
  for (const o of [out, monitor]) {
    if (!o) continue;
    const gain = o.ctx.createGain();
    gain.gain.value = use.volume;
    gain.connect(o.master);
    const source = o.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      if (sources.size === 0) setHit(id, false);
    };
    source.start(0, use.start, length);
  }
}

function stopAll(): void {
  for (const set of active.values()) for (const s of [...set]) s.stop();
}

// ---------- Oberfläche ----------

function renderPads(): void {
  const grid = $("grid");
  grid.replaceChildren();
  if (snap.state.pads.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Noch keine Sounds. Ziehe Dateien ins Fenster oder klicke auf „+ Sound hinzufügen“.";
    grid.append(empty);
    return;
  }
  for (const pad of snap.state.pads) {
    const el = document.createElement("div");
    el.className = `pad ${pad.color}`;
    el.dataset.pad = pad.id;
    el.tabIndex = 0;
    el.setAttribute("role", "button");

    const top = document.createElement("div");
    top.className = "top";
    const key = document.createElement("span");
    const failed = snap.failedHotkeys.includes(pad.id);
    key.className = `key${pad.hotkey ? "" : " none"}${failed ? " failed" : ""}`;
    key.textContent = pad.hotkey ? describeHotkey(pad.hotkey) : "ohne Kürzel";
    if (failed) key.title = "Dieses Kürzel ist von einem anderen Programm belegt.";
    const edit = document.createElement("button");
    edit.className = "edit";
    edit.textContent = "⋯";
    edit.title = "Bearbeiten";
    edit.setAttribute("aria-label", `${pad.name} bearbeiten`);
    edit.addEventListener("click", (e) => { e.stopPropagation(); openEditor(pad); });
    top.append(key, edit);

    const name = document.createElement("div");
    name.className = "name";
    name.textContent = pad.name;

    el.append(top, name);
    el.addEventListener("click", () => void play(pad.id));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void play(pad.id); } });
    grid.append(el);
  }
}

function renderStatus(): void {
  const chip = $("hotkey-chip");
  const failed = snap.failedHotkeys.length;
  chip.className = `chip ${failed ? "warn" : "live"}`;
  chip.textContent = failed ? `${failed} Kürzel belegt (anderes Programm)` : "● Kürzel aktiv, auch im Spiel";
  const volume = $<HTMLInputElement>("volume");
  volume.value = String(Math.round(snap.state.volume * 100));
  $("volume-label").textContent = `${volume.value}%`;
  const stopKey = $("stop-key");
  stopKey.textContent = `Stopp-Kürzel: ${describeHotkey(snap.state.stopHotkey) || "keins"}`;
  stopKey.classList.toggle("failed", snap.failedHotkeys.includes("stop"));
}

function render(): void {
  renderPads();
  renderStatus();
  for (const id of active.keys()) if ((active.get(id)?.size ?? 0) > 0) setHit(id, true);
}

async function loadDevices(askForNames: boolean): Promise<void> {
  if (askForNames) {
    // Gerätenamen gibt Chromium erst nach einer Mikrofon-Freigabe heraus. Es wird nichts aufgenommen: Stream sofort wieder zu.
    try {
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
    } catch {
      // ohne Freigabe bleiben die Geräte unbenannt
    }
  }
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId !== "default" && d.deviceId !== "communications");
  const fill = (select: HTMLSelectElement, first: string, current: string): void => {
    select.replaceChildren();
    select.append(new Option(first, ""));
    devices.forEach((d, i) => select.append(new Option(d.label || `Gerät ${i + 1}`, d.deviceId)));
    if (devices.some((d) => !d.label) && !askForNames) select.append(new Option("Gerätenamen anzeigen …", "__names__"));
    select.value = devices.some((d) => d.deviceId === current) ? current : "";
  };
  fill($<HTMLSelectElement>("device"), "Standard von Windows", snap.state.outputDeviceId);
  fill($<HTMLSelectElement>("monitor"), "Aus", snap.state.monitorDeviceId);
}

// ---------- Editor ----------

const editor = $<HTMLDialogElement>("editor");
let editing: Pad | null = null;
let draftKey = "";
let draftColor: PadColor = "teal";
let capturing: null | "pad" | "stop" = null;
let draftVolume = 1;
let draftStart = 0;
let draftEnd = 0; // in Sekunden, 0 = bis zum Ende
let editorBuffer: AudioBuffer | null = null;
const wave = $<HTMLCanvasElement>("ed-wave");

function setCapture(mode: null | "pad" | "stop"): void {
  capturing = mode;
  const btn = $("ed-key");
  btn.classList.toggle("listening", mode === "pad");
  btn.textContent = mode === "pad" ? "Taste drücken …" : describeHotkey(draftKey) || "kein Kürzel";
  if (!mode) renderStatus();
}

function editorError(message: string | null): void {
  const el = $("ed-error");
  el.hidden = !message;
  el.textContent = message ?? "";
}

function openEditor(pad: Pad): void {
  editing = pad;
  draftKey = pad.hotkey;
  draftColor = pad.color;
  draftVolume = pad.volume;
  draftStart = pad.start;
  draftEnd = pad.end;
  editorBuffer = null;
  $<HTMLInputElement>("ed-name").value = pad.name;
  $<HTMLInputElement>("ed-volume").value = String(Math.round(pad.volume * 100));
  $("ed-volume-label").textContent = `${Math.round(pad.volume * 100)}%`;
  editorError(null);
  setCapture(null);
  drawSwatches();
  drawWave();
  editor.showModal();
  void ensureAudio().then((c) => getBuffer(c.ctx, pad.id)).then((b) => {
    if (editing?.id !== pad.id) return;
    editorBuffer = b;
    drawWave();
  });
}

// Wellenform mit Start- und Endgriff. Ohne geladene Datei bleibt die Fläche leer.
function drawWave(): void {
  const g = wave.getContext("2d");
  if (!g) return;
  const w = wave.width;
  const h = wave.height;
  g.clearRect(0, 0, w, h);
  const buf = editorBuffer;
  const dur = buf?.duration ?? 0;
  if (!buf || dur <= 0) {
    $("ed-trim-label").textContent = "Wird geladen …";
    return;
  }
  const data = buf.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / w));
  const from = Math.floor((draftStart / dur) * w);
  const to = Math.floor(((draftEnd > 0 ? draftEnd : dur) / dur) * w);
  for (let x = 0; x < w; x++) {
    let peak = 0;
    for (let i = x * step; i < Math.min(data.length, (x + 1) * step); i++) peak = Math.max(peak, Math.abs(data[i] ?? 0));
    g.fillStyle = x >= from && x <= to ? "#2fe0c4" : "#2a3446";
    const half = Math.max(1, peak * (h / 2 - 4));
    g.fillRect(x, h / 2 - half, 1, half * 2);
  }
  g.fillStyle = "#ffc233";
  g.fillRect(from, 0, 4, h);
  g.fillRect(to - 3, 0, 4, h);
  $("ed-trim-label").textContent = `${draftStart.toFixed(2)} s – ${(draftEnd > 0 ? draftEnd : dur).toFixed(2)} s`;
}

let dragging: "start" | "end" | null = null;
function seconds(e: PointerEvent): number {
  const r = wave.getBoundingClientRect();
  const dur = editorBuffer?.duration ?? 0;
  return Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur));
}
wave.addEventListener("pointerdown", (e) => {
  if (!editorBuffer) return;
  const t = seconds(e);
  const end = draftEnd > 0 ? draftEnd : editorBuffer.duration;
  dragging = Math.abs(t - draftStart) <= Math.abs(t - end) ? "start" : "end";
  wave.setPointerCapture(e.pointerId);
});
wave.addEventListener("pointermove", (e) => {
  if (!dragging || !editorBuffer) return;
  const dur = editorBuffer.duration;
  const t = seconds(e);
  if (dragging === "start") {
    draftStart = Math.min(t, (draftEnd > 0 ? draftEnd : dur) - 0.05);
  } else {
    const end = Math.max(t, draftStart + 0.05);
    draftEnd = end >= dur - 0.005 ? 0 : end;
  }
  draftStart = Math.max(0, draftStart);
  drawWave();
});
wave.addEventListener("pointerup", () => { dragging = null; });
$("ed-trim-reset").addEventListener("click", () => { draftStart = 0; draftEnd = 0; drawWave(); });
$("ed-volume").addEventListener("input", (e) => {
  draftVolume = Number((e.target as HTMLInputElement).value) / 100;
  $("ed-volume-label").textContent = `${Math.round(draftVolume * 100)}%`;
});
$("ed-preview").addEventListener("click", () => {
  if (editing) void play(editing.id, { volume: draftVolume, start: draftStart, end: draftEnd });
});

function drawSwatches(): void {
  const box = $("ed-colors");
  box.replaceChildren();
  for (const color of COLORS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `swatch ${color}${color === draftColor ? " sel" : ""}`;
    b.setAttribute("aria-label", color);
    b.addEventListener("click", () => { draftColor = color; drawSwatches(); });
    box.append(b);
  }
}

document.addEventListener("keydown", (e) => {
  if (!capturing) return;
  e.preventDefault();
  if (e.key === "Escape") return setCapture(null);
  if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
  const acc = eventToAccelerator(e);
  if (!acc) return editorError("Diese Taste lässt sich nicht als Kürzel nutzen.");
  editorError(null);
  if (capturing === "stop") {
    capturing = null;
    void api.setSettings({ stopHotkey: acc }).then(apply);
    renderStatus();
    return;
  }
  draftKey = acc;
  setCapture(null);
}, true);

$("ed-key").addEventListener("click", () => setCapture("pad"));
$("ed-key-clear").addEventListener("click", () => { draftKey = ""; setCapture(null); });
$("ed-cancel").addEventListener("click", () => editor.close());
$("ed-delete").addEventListener("click", async () => {
  if (!editing) return;
  const id = editing.id;
  if (!window.confirm(`„${editing.name}“ löschen? Die Sound-Datei in der App wird entfernt, dein Original bleibt.`)) return;
  buffers.delete(id);
  if (apply(await api.removePad(id))) editor.close();
});
$("editor-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!editing) return;
  const res = await api.updatePad(editing.id, { name: $<HTMLInputElement>("ed-name").value, hotkey: draftKey, color: draftColor, volume: draftVolume, start: draftStart, end: draftEnd });
  if (res.ok) {
    apply(res);
    editor.close();
  } else {
    editorError(res.error ?? "Speichern fehlgeschlagen.");
  }
});
editor.addEventListener("close", () => { capturing = null; editing = null; editorBuffer = null; stopAll(); });

// ---------- Bedienung ----------

$("add").addEventListener("click", async () => apply(await api.pickSounds()));
$("stop").addEventListener("click", stopAll);
$("stop-key").addEventListener("click", () => { capturing = "stop"; $("stop-key").textContent = "Taste drücken …"; });
$("volume").addEventListener("input", (e) => {
  const v = Number((e.target as HTMLInputElement).value) / 100;
  if (main) main.master.gain.value = v;
  if (monitor) monitor.master.gain.value = v;
  $("volume-label").textContent = `${Math.round(v * 100)}%`;
});
$("volume").addEventListener("change", async (e) => apply(await api.setSettings({ volume: Number((e.target as HTMLInputElement).value) / 100 })));
$("device").addEventListener("change", async (e) => {
  const value = (e.target as HTMLSelectElement).value;
  if (value === "__names__") return void loadDevices(true);
  apply(await api.setSettings({ outputDeviceId: value }));
  await resetOuts();
});
$("monitor").addEventListener("change", async (e) => {
  const value = (e.target as HTMLSelectElement).value;
  if (value === "__names__") return void loadDevices(true);
  apply(await api.setSettings({ monitorDeviceId: value }));
  await resetOuts();
});

window.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length > 0) apply(await api.addSounds(paths));
});

api.onPlay((id) => void play(id));
api.onStopAll(stopAll);
api.onSnapshot((s) => { snap = s; render(); });

async function init(): Promise<void> {
  snap = await api.getSnapshot();
  render();
  await loadDevices(false);
}
void init();
