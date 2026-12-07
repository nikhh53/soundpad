export type PadColor = "red" | "yellow" | "teal" | "blue" | "green";

export interface Pad {
  id: string;
  name: string;
  /** Dateiname im Sound-Ordner der App (`<id>.<endung>`). */
  file: string;
  /** Tastenkürzel im Electron-Format, z. B. "num7" oder "Control+F5". Leer = keins. */
  hotkey: string;
  color: PadColor;
}

export interface State {
  pads: Pad[];
  /** Lautstärke 0 bis 1. */
  volume: number;
  /** Leer = Standard-Ausgabe von Windows. */
  outputDeviceId: string;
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
  updatePad(id: string, patch: { name?: string; hotkey?: string; color?: PadColor }): Promise<Result<Snapshot>>;
  removePad(id: string): Promise<Result<Snapshot>>;
  setSettings(patch: { volume?: number; outputDeviceId?: string; stopHotkey?: string }): Promise<Result<Snapshot>>;
  readSound(id: string): Promise<ArrayBuffer | null>;
  pathForFile(file: File): string;
  onPlay(handler: (id: string) => void): void;
  onStopAll(handler: () => void): void;
  onSnapshot(handler: (snapshot: Snapshot) => void): void;
}
