/**
 * Unit tests for the terminal session registry — the piece that decouples a
 * shell's lifecycle from the WebSocket so a page refresh re-attaches instead of
 * killing the shell. node-pty (native) and the workspace layer are mocked so the
 * test is pure in-memory: workspaceRoot() → null disables disk persistence.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// A single controllable fake PTY, shared by spawn(); handlers let the test emit
// output and exit. Hoisted so the vi.mock factory below can reference it.
const h = vi.hoisted(() => {
  const handlers: { data?: (d: string) => void; exit?: () => void } = {};
  const pty = {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onData: (cb: any) => {
      handlers.data = cb;
      return { dispose: vi.fn() };
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onExit: (cb: any) => {
      handlers.exit = cb;
      return { dispose: vi.fn() };
    },
  };
  return { handlers, pty, spawn: vi.fn(() => pty) };
});

vi.mock("node-pty", () => ({ spawn: h.spawn }));
vi.mock("../workspace/active", () => ({ readActiveWorkspace: () => null }));
vi.mock("../workspace/paths", () => ({ workspaceRoot: () => null }));
vi.mock("./round-shim", () => ({ ensureRoundOnPath: () => null }));

import {
  attachClient,
  closeSession,
  detachClient,
  listSessions,
  spawnSession,
} from "./session-registry";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FakeWs = { readyState: number; sent: any[]; send: (s: string) => void };

function mkWs(): FakeWs {
  return {
    readyState: 1, // WebSocket.OPEN
    sent: [],
    send(s: string) {
      this.sent.push(JSON.parse(s));
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asWs = (w: FakeWs) => w as any;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("session registry", () => {
  it("replays scrollback on re-attach and keeps the shell alive across detach", () => {
    const id = "sess-replay";
    const ws1 = mkWs();

    // Attach a fresh tab: no shell yet, so it reports ended (alive:false).
    attachClient(id, 1, asWs(ws1));
    expect(ws1.sent.at(-1)).toEqual({ type: "status", alive: false });

    // Spawn the shell and stream some output.
    spawnSession(id, 1, "dark");
    expect(h.spawn).toHaveBeenCalledTimes(1);
    expect(ws1.sent).toContainEqual({ type: "status", alive: true });
    h.handlers.data?.("hello world");
    expect(ws1.sent).toContainEqual({ type: "data", data: "hello world" });

    // A refreshed client re-attaches: it gets the scrollback replayed first,
    // then the current (alive) status.
    const ws2 = mkWs();
    attachClient(id, 1, asWs(ws2));
    expect(ws2.sent[0]).toEqual({ type: "data", data: "hello world" });
    expect(ws2.sent).toContainEqual({ type: "status", alive: true });

    // Detaching the original socket must NOT kill the shell.
    detachClient(id, asWs(ws1));
    expect(h.pty.kill).not.toHaveBeenCalled();
    expect(listSessions().find((s) => s.id === id)?.alive).toBe(true);
  });

  it("marks the session ended (history kept) when the shell exits", () => {
    const id = "sess-exit";
    const ws = mkWs();
    attachClient(id, 1, asWs(ws));
    spawnSession(id, 1, "light");
    h.handlers.data?.("output before exit");

    h.handlers.exit?.();

    expect(ws.sent).toContainEqual({ type: "status", alive: false });
    const rec = listSessions().find((s) => s.id === id);
    expect(rec?.alive).toBe(false);
    expect(rec?.hasHistory).toBe(true); // scrollback retained for replay
  });

  it("close kills the shell and drops the session", () => {
    const id = "sess-close";
    const ws = mkWs();
    attachClient(id, 1, asWs(ws));
    spawnSession(id, 1, "light");

    closeSession(id);

    expect(h.pty.kill).toHaveBeenCalledTimes(1);
    expect(listSessions().find((s) => s.id === id)).toBeUndefined();
  });
});
