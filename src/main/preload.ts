import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { SoundpadApi } from "../shared/types.js";

const api: SoundpadApi = {
  getSnapshot: () => ipcRenderer.invoke("snapshot:get"),
  addSounds: (paths) => ipcRenderer.invoke("sounds:add", paths),
  pickSounds: () => ipcRenderer.invoke("sounds:pick"),
  updatePad: (id, patch) => ipcRenderer.invoke("pad:update", id, patch),
  removePad: (id) => ipcRenderer.invoke("pad:remove", id),
  setSettings: (patch) => ipcRenderer.invoke("settings:set", patch),
  readSound: async (id) => {
    const data: Uint8Array | null = await ipcRenderer.invoke("sound:read", id);
    return data ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer) : null;
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
  onPlay: (handler) => { ipcRenderer.on("play", (_e, id: string) => handler(id)); },
  onStopAll: (handler) => { ipcRenderer.on("stop-all", () => handler()); },
  onSnapshot: (handler) => { ipcRenderer.on("snapshot", (_e, s) => handler(s)); },
};

contextBridge.exposeInMainWorld("soundpad", api);
