import { contextBridge, ipcRenderer } from "electron";

/**
 * Exposes a tiny, audited bridge to the renderer as `window.round`. The web UI
 * progressively enhances on these: the workspace gate uses pickFolder, the
 * sidebar uses reveal. Everything else stays plain web.
 */
contextBridge.exposeInMainWorld("round", {
  pickFolder: (opts?: { create?: boolean }): Promise<string | null> =>
    ipcRenderer.invoke("round:pickFolder", opts ?? {}),
  reveal: (path: string): void => {
    void ipcRenderer.invoke("round:reveal", path);
  },
  // The terminal itself connects to the local PTY WebSocket the Next server
  // exposes (lib/terminal/pty-server.ts) — no Electron IPC needed.
});
