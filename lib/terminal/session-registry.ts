import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as pty from "node-pty";
import { WebSocket } from "ws";

import { readActiveWorkspace } from "../workspace/active";
import { workspaceRoot } from "../workspace/paths";
import { ensureRoundOnPath } from "./round-shim";

/**
 * Server-side terminal session registry — the piece that makes the in-app
 * terminal survive a page refresh. A WebSocket used to *own* a shell (closing
 * the socket killed the PTY); here a session is a long-lived record that
 * WebSockets attach to and detach from as views. A refresh drops the socket but
 * the shell — and any running process like `claude` — keeps going, and the new
 * socket replays the scrollback so the founder sees their history again.
 *
 * Durability has two layers:
 *  - In-memory: the registry Map (kept on a global so it survives Next HMR, like
 *    the `__roundPtyStarted` flag in pty-server.ts). Handles page refresh while
 *    the server process stays alive — live processes included.
 *  - On disk: each session's scrollback is flushed to `<ws>/.round/terminal/` so
 *    even a full app/server restart can replay prior output (read-only — the
 *    process itself can't survive the process that hosted it). `restoreFromDisk`
 *    loads these as "ended" sessions on boot.
 */

/** Cap per-session scrollback so a chatty process can't grow memory unbounded. */
const SCROLLBACK_CAP = 512 * 1024;
/** Coalesce disk writes — flush at most this often per session while streaming. */
const FLUSH_MS = 1000;

type TermSessionRec = {
  id: string;
  /** Display number shown in the tab ("Terminal 3"); assigned by the client. */
  n: number;
  /** The live shell, or null when the session has ended (history-only). */
  pty: pty.IPty | null;
  /** Capped tail of everything the shell has emitted, replayed on attach. */
  scrollback: string;
  /** Every socket currently viewing this session; broadcast target for output. */
  clients: Set<WebSocket>;
  alive: boolean;
  createdAt: string;
  /** Pending throttled-flush handle, or null when no write is scheduled. */
  flushTimer: ReturnType<typeof setTimeout> | null;
};

/** Keep the registry on a global so it persists across Next dev HMR reloads. */
function sessions(): Map<string, TermSessionRec> {
  const g = globalThis as unknown as { __roundTermSessions?: Map<string, TermSessionRec> };
  if (!g.__roundTermSessions) g.__roundTermSessions = new Map();
  return g.__roundTermSessions;
}

// ── socket helpers ──────────────────────────────────────────────────────────

function send(ws: WebSocket, obj: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function broadcast(rec: TermSessionRec, obj: unknown): void {
  for (const ws of rec.clients) send(ws, obj);
}

// ── disk persistence ────────────────────────────────────────────────────────

/** `<ws>/.round/terminal`, or null when running without a workspace (dev web). */
function dir(): string | null {
  const root = workspaceRoot();
  return root ? join(root, ".round", "terminal") : null;
}

function logPath(id: string): string | null {
  const d = dir();
  return d ? join(d, `${sanitize(id)}.log`) : null;
}

function indexPath(): string | null {
  const d = dir();
  return d ? join(d, "sessions.json") : null;
}

/** Session ids are client-generated; keep them filesystem-safe for the log name. */
function sanitize(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/** Throttled write of the scrollback tail; the index is small so it's written eagerly. */
function scheduleFlush(rec: TermSessionRec): void {
  if (rec.flushTimer) return;
  rec.flushTimer = setTimeout(() => {
    rec.flushTimer = null;
    flush(rec);
  }, FLUSH_MS);
}

function flush(rec: TermSessionRec): void {
  const p = logPath(rec.id);
  if (!p) return;
  try {
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, rec.scrollback);
  } catch {
    /* best-effort: a missing/read-only workspace shouldn't break the terminal */
  }
}

/** Rewrite sessions.json from the live map so a restart can list prior sessions. */
function persistIndex(): void {
  const p = indexPath();
  if (!p) return;
  const items = [...sessions().values()].map((r) => ({
    id: r.id,
    n: r.n,
    createdAt: r.createdAt,
  }));
  try {
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, JSON.stringify(items, null, 2));
  } catch {
    /* best-effort */
  }
}

function removeLog(id: string): void {
  const p = logPath(id);
  if (!p) return;
  try {
    rmSync(p);
  } catch {
    /* already gone */
  }
}

// ── lifecycle ───────────────────────────────────────────────────────────────

function getOrCreate(id: string, n: number): TermSessionRec {
  const map = sessions();
  let rec = map.get(id);
  if (!rec) {
    rec = {
      id,
      n,
      pty: null,
      scrollback: "",
      clients: new Set(),
      alive: false,
      createdAt: new Date().toISOString(),
      flushTimer: null,
    };
    map.set(id, rec);
  }
  return rec;
}

function append(rec: TermSessionRec, data: string): void {
  rec.scrollback += data;
  if (rec.scrollback.length > SCROLLBACK_CAP) {
    rec.scrollback = rec.scrollback.slice(rec.scrollback.length - SCROLLBACK_CAP);
  }
}

/**
 * Attach a socket as a view onto session `id`, creating an empty record if it's
 * brand new. Replays the scrollback so the founder sees prior output, then sends
 * the current liveness so the client can decide whether to spawn / show Restart.
 * Never spawns a shell — that's an explicit `spawnSession` call.
 */
export function attachClient(id: string, n: number, ws: WebSocket): void {
  const rec = getOrCreate(id, n);
  rec.clients.add(ws);
  if (rec.scrollback) send(ws, { type: "data", data: rec.scrollback });
  send(ws, { type: "status", alive: rec.alive });
}

export function detachClient(id: string, ws: WebSocket): void {
  // Detach only — the shell stays alive with no viewers until explicitly closed.
  sessions().get(id)?.clients.delete(ws);
}

/**
 * Spawn (or respawn) the shell for session `id`. Used for a brand-new tab and
 * for "Restart shell" on an ended session. No-ops if a shell is already running.
 * Output streams to every attached client and to the scrollback ring + disk.
 */
export function spawnSession(id: string, n: number, bg: string | null): void {
  const rec = getOrCreate(id, n);
  rec.n = n;
  if (rec.alive && rec.pty) return;

  const cwd = readActiveWorkspace() ?? process.env.ROUND_WORKSPACE ?? process.cwd();
  const shell =
    process.env.SHELL || (process.platform === "win32" ? "powershell.exe" : "bash");
  const roundBin = ensureRoundOnPath();
  const basePath = process.env.PATH ?? "";

  const term = pty.spawn(shell, [], {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    cwd,
    env: {
      ...process.env,
      TERM: "xterm-256color",
      PATH: roundBin ? `${roundBin}:${basePath}` : basePath,
      // fg;bg color indices — bg 15 (white) = light terminal, bg 0 (black) = dark.
      COLORFGBG: bg === "dark" ? "15;0" : "0;15",
    } as Record<string, string>,
  });

  rec.pty = term;
  rec.alive = true;

  term.onData((data) => {
    append(rec, data);
    broadcast(rec, { type: "data", data });
    scheduleFlush(rec);
  });
  term.onExit(() => {
    rec.alive = false;
    rec.pty = null;
    broadcast(rec, { type: "status", alive: false });
    flush(rec); // keep history; the session lingers until explicitly closed
  });

  broadcast(rec, { type: "status", alive: true });
  persistIndex();
}

export function writeInput(id: string, data: string): void {
  sessions().get(id)?.pty?.write(data);
}

export function resize(id: string, cols: number, rows: number): void {
  const rec = sessions().get(id);
  if (!rec?.pty) return;
  try {
    rec.pty.resize(cols, rows);
  } catch {
    /* terminal gone between check and call */
  }
}

/** Explicit close: kill the shell and drop the session + its persisted history. */
export function closeSession(id: string): void {
  const map = sessions();
  const rec = map.get(id);
  if (rec) {
    if (rec.flushTimer) clearTimeout(rec.flushTimer);
    try {
      rec.pty?.kill();
    } catch {
      /* already dead */
    }
    map.delete(id);
  }
  removeLog(id);
  persistIndex();
}

/** Snapshot for the dock to restore the authoritative session set on mount. */
export function listSessions(): Array<{
  id: string;
  n: number;
  alive: boolean;
  createdAt: string;
  hasHistory: boolean;
}> {
  return [...sessions().values()].map((r) => ({
    id: r.id,
    n: r.n,
    alive: r.alive,
    createdAt: r.createdAt,
    hasHistory: r.scrollback.length > 0,
  }));
}

/**
 * Load sessions persisted before the current process started as ended
 * (history-only) records, so a full app restart still shows prior output. Their
 * shells are gone; the client offers "Restart shell" to spawn a fresh one under
 * the same id. Skips ids already live in this process.
 */
export function restoreFromDisk(): void {
  const map = sessions();
  const ip = indexPath();
  if (!ip || !existsSync(ip)) return;
  let items: Array<{ id?: string; n?: number; createdAt?: string }>;
  try {
    items = JSON.parse(readFileSync(ip, "utf8"));
  } catch {
    return;
  }
  if (!Array.isArray(items)) return;
  for (const it of items) {
    if (!it?.id || map.has(it.id)) continue;
    let scrollback = "";
    const lp = logPath(it.id);
    if (lp && existsSync(lp)) {
      try {
        scrollback = readFileSync(lp, "utf8");
      } catch {
        /* unreadable log — treat as empty history */
      }
    }
    map.set(it.id, {
      id: it.id,
      n: typeof it.n === "number" ? it.n : 1,
      pty: null,
      scrollback,
      clients: new Set(),
      alive: false,
      createdAt: it.createdAt ?? new Date().toISOString(),
      flushTimer: null,
    });
  }
}
