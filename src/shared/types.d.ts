export type PadColor = "red" | "yellow" | "teal" | "blue" | "green";

export interface Pad {
  id: string;
  name: string;
  /** Dateiname im Sound-Ordner der App (`<id>.<endung>`). */
  file: string;
  /** Tastenkürzel im Electron-Format, z. B. "num7" oder "Control+F5". Leer = keins. */
  hotkey: string;
  color: PadColor;
  /** Lautstärke dieses Sounds, 0 bis 1 (Standard 1). */
  volume: number;
  /** Schnitt in Sekunden: Start, und Ende (0 = bis zum Ende der Datei). */
  start: number;
  end: number;
}

export interface State {
  pads: Pad[];
  /** Lautstärke 0 bis 1. */
  volume: number;
  /** Leer = Standard-Ausgabe von Windows. */
  outputDeviceId: string;
  /** Zweites Ausgabegerät, damit man den Sound selbst hört (z. B. Kopfhörer). Leer = aus. */
  monitorDeviceId: string;
  /** Kürzel, das alle Sounds stoppt. */
  stopHotkey: string;
}

export interface Snapshot {
  state: State;
  /** Pad-IDs (und "stop"), deren Kürzel nicht registriert werden konnte (z. B. von einem anderen Programm belegt). */
  failedHotkeys: string[];
}

export interface Result<T = undefined> {
  ok: boolean;
  error?: string;
  value?: T;
}

export interface SoundpadApi {
  getSnapshot(): Promise<Snapshot>;
  addSounds(paths: string[]): Promise<Result<Snapshot>>;
  pickSounds(): Promise<Result<Snapshot>>;
  updatePad(id: string, patch: { name?: string; hotkey?: string; color?: PadColor; volume?: number; start?: number; end?: number }): Promise<Result<Snapshot>>;
  removePad(id: string): Promise<Result<Snapshot>>;
  setSettings(patch: { volume?: number; outputDeviceId?: string; monitorDeviceId?: string; stopHotkey?: string }): Promise<Result<Snapshot>>;
  readSound(id: string): Promise<ArrayBuffer | null>;
  pathForFile(file: File): string;
  onPlay(handler: (id: string) => void): void;
  onStopAll(handler: () => void): void;
  onSnapshot(handler: (snapshot: Snapshot) => void): void;
}
