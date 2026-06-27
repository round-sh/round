import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";

/**
 * Electron shell for round.sh. It does NOT render the app itself — it spawns the
 * Next.js production server as a child Node process and loads it in a window.
 * Keeping the app in a real Node server means better-sqlite3, server actions,
 * and SSR all work exactly as they do on the web.
 *
 * Dev:  run `pnpm dev` (Next on :3000) then `pnpm desktop:dev` — set
 *       DESKTOP_DEV_URL to point at it.
 * Prod: packaged build spawns `.next/standalone/server.js`.
 */

let serverProcess: ChildProcess | null = null;
let mainWindow: BrowserWindow | null = null;

/** Display name from branding.json (Settings → Branding), falling back to the
 * upstream default. Mirrors lib/branding.ts; inlined so the Electron main bundle
 * stays free of app-code imports (like the dotenv parsing above). */
function brandName(): string {
  try {
    const dir = process.env.ROUND_CONFIG_DIR?.trim() || app.getPath("userData");
    const b = JSON.parse(readFileSync(join(dir, "branding.json"), "utf8")) as { appNameLong?: string };
    if (b.appNameLong?.trim()) return b.appNameLong.trim();
  } catch {
    /* no override → default */
  }
  return "round.sh";
}

/** Find a free localhost port (so two instances don't collide). */
function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

/** Poll until the server answers, or time out. */
async function waitForServer(url: string, timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status > 0) return;
    } catch {
      /* not up yet */
    }
    if (Date.now() - start > timeoutMs) throw new Error(`Server did not start: ${url}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * Load the repo's `.env.local` into this process, filling only UNSET keys, so the
 * spawned server inherits API tokens (X_API_BEARER_TOKEN for the Engage feed,
 * EXA/ANTHROPIC for enrichment) — the standalone server doesn't read `.env.local`
 * itself. Mirrors the round CLI's loader. No-op when the file is absent.
 */
function loadDotEnvLocal(appRoot: string): void {
  let raw: string;
  try {
    raw = readFileSync(join(appRoot, ".env.local"), "utf8");
  } catch {
    return; // no .env.local — shell-exported vars still work
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Spawn the bundled Next standalone server; returns its base URL. */
async function startServer(): Promise<string> {
  const devUrl = process.env.DESKTOP_DEV_URL?.trim();
  if (devUrl) return devUrl; // dev: attach to a running `next dev`

  const port = await findFreePort();
  // In a packaged app, resources live under process.resourcesPath/app.
  const appRoot = app.isPackaged ? join(process.resourcesPath, "app") : process.cwd();
  const serverEntry = join(appRoot, ".next", "standalone", "server.js");
  if (!existsSync(serverEntry)) {
    throw new Error(`Missing Next standalone server. Run \`pnpm build\` first (looked at ${serverEntry}).`);
  }

  loadDotEnvLocal(appRoot); // so the server inherits X/Exa/Anthropic tokens

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: appRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1", // run the child as plain Node, not Electron
      NODE_ENV: "production",
      ROUND_DESKTOP: "1", // marks the server as the desktop app (enables auto-sync)
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      // App-level config + migration/seed assets live under userData/resources.
      ROUND_CONFIG_DIR: app.getPath("userData"),
      ROUND_MIGRATIONS_DIR: join(appRoot, "drizzle"),
      ROUND_SEED_DIR: join(appRoot, "db"),
      ROUND_TEMPLATE_DIR: join(appRoot, "assets", "workspace-template"),
    },
    stdio: "inherit",
  });

  const url = `http://127.0.0.1:${port}`;
  await waitForServer(url);
  return url;
}

async function createWindow() {
  const baseUrl = await startServer();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 940,
    minHeight: 640,
    title: brandName(),
    backgroundColor: "#f7f7f4",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // Chromium's built-in PDF viewer (used by the files PDF preview iframe).
      plugins: true,
    },
  });

  await mainWindow.loadURL(baseUrl);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// ── IPC: native capabilities the renderer can't do on its own ───────────────

ipcMain.handle("round:pickFolder", async (_evt, opts: { create?: boolean } = {}) => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: opts.create ? "Choose a folder for your workspace" : `Open a ${brandName()} workspace`,
    buttonLabel: opts.create ? "Create here" : "Open",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle("round:reveal", (_evt, path: string) => {
  if (typeof path === "string" && path) shell.showItemInFolder(path);
});

// ── App lifecycle ───────────────────────────────────────────────────────────

app.whenReady().then(createWindow).catch((err) => {
  dialog.showErrorBox(`${brandName()} failed to start`, String(err?.message ?? err));
  app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("quit", () => {
  serverProcess?.kill();
});
