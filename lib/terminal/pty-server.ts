import { WebSocketServer, type WebSocket } from "ws";

import {
  attachClient,
  closeSession,
  detachClient,
  resize,
  spawnSession,
  writeInput,
} from "./session-registry";

/**
 * Local terminal transport. A browser can't spawn a shell, but the Next server
 * runs on the founder's own machine — so we expose a WebSocket the in-app
 * terminal connects to. The shells themselves live in the session registry
 * (lib/terminal/session-registry.ts); this file just wires sockets to sessions
 * so a refresh can drop and re-attach a socket without killing the shell.
 * Auto-started from instrumentation.ts; same in `pnpm dev` and the Electron shell.
 *
 * Safety: bound to 127.0.0.1 (loopback only) and Origin-checked to localhost so
 * a random website can't open a socket and run commands on the machine.
 */

const DEFAULT_PORT = 3939;

function port(): number {
  const p = Number(process.env.ROUND_PTY_PORT);
  return Number.isFinite(p) && p > 0 ? p : DEFAULT_PORT;
}

/** Only allow same-machine browser origins (blocks remote sites; DNS-rebind safe). */
function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true; // non-browser clients (Electron renderer file://, tests)
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

type ClientMsg =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "spawn"; bg?: string }
  | { type: "close" };

/**
 * Start the PTY WebSocket server once per process. Idempotent across HMR via a
 * global flag. Each connection attaches to the session named by its `sid` query
 * param (the client persists ids across reloads); the shell is spawned lazily on
 * a `spawn` message and outlives the socket.
 */
export function startPtyServer(): void {
  const g = globalThis as unknown as { __roundPtyStarted?: boolean };
  if (g.__roundPtyStarted) return;
  g.__roundPtyStarted = true;

  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: port(),
    verifyClient: (info: { origin?: string }) => originAllowed(info.origin),
  });

  wss.on("connection", (ws: WebSocket, req: { url?: string }) => {
    const url = new URL(req.url ?? "/", "ws://localhost");
    const sid = url.searchParams.get("sid");
    if (!sid) {
      ws.close();
      return;
    }
    const n = Number(url.searchParams.get("n")) || 1;

    // Attach as a view: replays prior scrollback and reports liveness. Does not
    // spawn — the client sends `spawn` for a brand-new tab or a restart.
    attachClient(sid, n, ws);

    ws.on("message", (raw) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === "input") writeInput(sid, msg.data);
      else if (msg.type === "resize" && msg.cols > 0 && msg.rows > 0)
        resize(sid, msg.cols, msg.rows);
      else if (msg.type === "spawn") spawnSession(sid, n, msg.bg ?? null);
      else if (msg.type === "close") closeSession(sid);
    });

    // Refresh/close just detaches this view — the shell keeps running until the
    // founder explicitly closes the session (close message or DELETE endpoint).
    ws.on("close", () => detachClient(sid, ws));
  });

  wss.on("error", (err) => {
    // Most commonly EADDRINUSE on a stale port — log and let the existing
    // server keep serving rather than crash the app.
    console.error(`[round] terminal server error: ${(err as Error).message}`);
  });

  wss.on("listening", () => {
    console.log(`[round] terminal ready on ws://127.0.0.1:${port()}`);
  });
}
