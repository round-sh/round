"use client";

import { PanelRightClose, Plus, TerminalSquare, X } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAccent } from "@/components/workspace/accent-provider";
import { getTermTheme } from "@/lib/terminal/themes";
import { DEFAULT_ACCENT } from "@/lib/theme/accents";
import { cn } from "@/lib/utils";
import { useTerminal, type TermSession } from "./terminal-provider";

/**
 * The in-app terminal. Each session connects an xterm.js view to a server-side
 * shell over a WebSocket (see lib/terminal/pty-server.ts) — fully interactive in
 * the browser (`pnpm dev`) and the desktop shell, opened in the active workspace
 * folder. Run `claude` or `round` here. The shell outlives the socket, so a
 * refresh re-attaches by session id and replays scrollback rather than losing
 * it; background tabs stay alive. Multiple sessions are supported as tabs.
 */

type ShortcutAction = "next" | "prev" | "new" | "close";

function ptyUrl(sid: string, n: number): string {
  const fromEnv = process.env.NEXT_PUBLIC_ROUND_PTY_PORT;
  const port = fromEnv && fromEnv.length > 0 ? fromEnv : "3939";
  const host = typeof window !== "undefined" ? window.location.hostname : "127.0.0.1";
  return `ws://${host}:${port}/?sid=${encodeURIComponent(sid)}&n=${n}`;
}

/** Socket-level state. Shell-level liveness is tracked separately (`alive`). */
type Status = "connecting" | "connected" | "closed";

function TerminalView({
  session,
  active,
  onShortcut,
  onStatus,
}: {
  session: TermSession;
  active: boolean;
  onShortcut: (a: ShortcutAction) => void;
  onStatus: (alive: boolean) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const termRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fitRef = useRef<any>(null);
  const onShortcutRef = useRef(onShortcut);
  const onStatusRef = useRef(onStatus);
  const sessionRef = useRef(session);
  const wsRef = useRef<WebSocket | undefined>(undefined);
  const spawnSentRef = useRef(false);
  const [status, setStatus] = useState<Status>("connecting");
  // Shell liveness, distinct from the socket: a refreshed/restored session can
  // have an open socket but a shell that has ended (history-only).
  const [alive, setAliveState] = useState(session.alive);
  const [everAlive, setEverAlive] = useState(session.alive);
  const [attempt, setAttempt] = useState(0); // bump to reconnect
  const { resolvedTheme } = useTheme();
  const { accent } = useAccent();
  const dark = resolvedTheme === "dark";
  const darkRef = useRef(false);
  const accentRef = useRef(DEFAULT_ACCENT);

  // Keep the latest handlers (and theme) reachable from the (once-created)
  // xterm. Declared before the create effect so darkRef and accentRef are
  // current by the time the terminal is constructed.
  useEffect(() => {
    onShortcutRef.current = onShortcut;
    onStatusRef.current = onStatus;
    sessionRef.current = session;
    darkRef.current = dark;
    accentRef.current = accent;
  });

  // Ask the server to (re)spawn this session's shell — used to start a brand-new
  // tab's shell and to "Restart shell" on an ended one.
  const requestSpawn = () => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      spawnSentRef.current = true;
      ws.send(JSON.stringify({ type: "spawn", bg: darkRef.current ? "dark" : "light" }));
    }
  };

  // Recolor the (once-created) xterm live when the app theme or accent flips.
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = getTermTheme(accent, dark);
    }
  }, [dark, accent]);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | undefined;
    let ro: ResizeObserver | undefined;
    let onWindowResize: (() => void) | undefined;

    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/xterm/css/xterm.css"),
      ]);
      if (disposed || !hostRef.current) return;

      const term = new Terminal({
        cursorBlink: true,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        fontSize: 13,
        // "Paper" themes matching app/globals.css brand tokens, so the terminal
        // blends into the app in either color scheme (see lib/terminal/themes.ts).
        theme: getTermTheme(accentRef.current, darkRef.current),
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(hostRef.current);
      termRef.current = term;
      fitRef.current = fit;

      // Intercept session shortcuts before the shell sees them:
      // Ctrl/Cmd+Alt+→/← cycle tabs, +T new, +W close.
      term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
        if (e.type !== "keydown") return true;
        const mod = e.ctrlKey || e.metaKey;
        if (!mod || !e.altKey) return true;
        const k = e.key.toLowerCase();
        const action: ShortcutAction | null =
          e.key === "ArrowRight" ? "next" : e.key === "ArrowLeft" ? "prev" : k === "t" ? "new" : k === "w" ? "close" : null;
        if (!action) return true;
        onShortcutRef.current(action);
        return false;
      });

      const safeFit = () => {
        try {
          fit.fit();
        } catch {
          /* host not measurable (collapsed/hidden) */
        }
      };
      safeFit();

      const send = (o: unknown) => {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
      };

      ws = new WebSocket(ptyUrl(sessionRef.current.id, sessionRef.current.n));
      wsRef.current = ws;
      ws.onopen = () => {
        if (disposed) return;
        setStatus("connected");
        send({ type: "resize", cols: term.cols, rows: term.rows });
        // A brand-new tab spawns its shell now. Restored tabs attach-only and
        // rely on the server's status frame: alive → keep going, ended → Restart.
        if (sessionRef.current.fresh && !spawnSentRef.current) requestSpawn();
        if (active) term.focus();
      };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data as string);
          if (msg.type === "data") term.write(msg.data);
          else if (msg.type === "status") {
            setAliveState(msg.alive);
            if (msg.alive) setEverAlive(true);
            onStatusRef.current(msg.alive);
          }
        } catch {
          /* ignore malformed frame */
        }
      };
      ws.onclose = () => {
        if (!disposed) setStatus("closed");
      };
      ws.onerror = () => {
        if (!disposed) setStatus("closed");
      };

      term.onData((data: string) => send({ type: "input", data }));

      const doFit = () => {
        safeFit();
        send({ type: "resize", cols: term.cols, rows: term.rows });
      };
      ro = new ResizeObserver(doFit);
      ro.observe(hostRef.current);
      onWindowResize = doFit;
      window.addEventListener("resize", onWindowResize);
    })();

    return () => {
      disposed = true;
      ro?.disconnect();
      if (onWindowResize) window.removeEventListener("resize", onWindowResize);
      ws?.close();
      wsRef.current = undefined;
      termRef.current?.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [attempt]);

  // When this tab becomes active it may have been hidden (unmeasurable) — refit
  // and focus so it fills the dock and takes input.
  useEffect(() => {
    if (!active) return;
    const id = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        /* not measurable yet */
      }
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [active, status]);

  // The shell has ended (vs. just connecting) when the socket is up but no PTY
  // is alive. Don't flash this for a brand-new tab that hasn't spawned yet.
  const ended = status === "connected" && !alive && (everAlive || !session.fresh);

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="h-full w-full p-2" />
      {(status !== "connected" || ended) && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-border bg-muted/80 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-sm">
          <span>
            {status === "connecting"
              ? "Connecting to local terminal…"
              : status === "closed"
                ? "Disconnected."
                : "Session ended."}
          </span>
          {status === "closed" ? (
            <button
              type="button"
              className="text-foreground underline-offset-2 hover:underline"
              onClick={() => {
                setStatus("connecting");
                setAttempt((n) => n + 1);
              }}
            >
              Reconnect
            </button>
          ) : ended ? (
            <button
              type="button"
              className="text-foreground underline-offset-2 hover:underline"
              onClick={requestSpawn}
            >
              Restart shell
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

const WIDTH_KEY = "round:terminal:width";
const MIN_WIDTH = 340;
const DEFAULT_WIDTH = 460;

/** Right-side, full-height, tabbed terminal dock that pushes content left. */
export function TerminalDock() {
  const { open, sessions, activeId, closeDock, newSession, closeSession, setActive, cycle, setAlive } =
    useTerminal();

  // Drag-to-resize width, persisted across sessions.
  const [width, setWidth] = useState<number>(() => {
    if (typeof window === "undefined") return DEFAULT_WIDTH;
    const saved = Number(window.localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(saved) && saved >= MIN_WIDTH ? saved : DEFAULT_WIDTH;
  });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") window.localStorage.setItem(WIDTH_KEY, String(width));
  }, [width]);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    setDragging(true);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: PointerEvent) => {
      const max = Math.min(window.innerWidth - 360, 1100);
      const next = Math.min(Math.max(startW + (startX - ev.clientX), MIN_WIDTH), max);
      setWidth(next);
    };
    const onUp = () => {
      setDragging(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const onShortcut = (a: ShortcutAction) => {
    if (a === "next") cycle(1);
    else if (a === "prev") cycle(-1);
    else if (a === "new") newSession();
    else if (a === "close" && activeId) closeSession(activeId);
  };

  const hasSessions = sessions.length > 0;

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-svh shrink-0 flex-col overflow-hidden border-l bg-card",
        !open && "border-l-0",
        !dragging && "transition-[width] duration-200 ease-out",
      )}
      style={{ width: open ? width : 0 }}
      aria-hidden={!open}
    >
      {open && (
        <div
          onPointerDown={startResize}
          title="Drag to resize"
          className={cn(
            "absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize select-none transition-colors",
            dragging ? "bg-primary/40" : "bg-transparent hover:bg-primary/25",
          )}
        />
      )}

      {hasSessions && (
        <div className={cn("flex h-full flex-col", open ? "flex" : "hidden")}>
          {/* Tab bar */}
          <div className="flex items-center gap-1 border-b border-border pl-2 pr-1.5 py-1">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {sessions.map((s) => {
                const isActive = s.id === activeId;
                return (
                  <div
                    key={s.id}
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActive(s.id)}
                    className={cn(
                      "group flex shrink-0 cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-xs",
                      isActive
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <span
                      title={s.alive ? "Shell running" : "Shell ended (history only)"}
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        s.alive ? "bg-primary" : "border border-muted-foreground/40",
                      )}
                    />
                    <span>Terminal {s.n}</span>
                    <button
                      type="button"
                      title="Close session"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeSession(s.id);
                      }}
                      className={cn(
                        "-mr-0.5 ml-0.5 rounded p-0.5 hover:bg-foreground/10",
                        isActive ? "opacity-70" : "opacity-0 group-hover:opacity-70",
                      )}
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={newSession}
                title="New terminal (⌘T)"
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={closeDock}
              className="size-6 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Hide terminal"
            >
              <PanelRightClose className="size-3.5" />
            </Button>
          </div>

          {/* Session bodies — all mounted; only the active one is shown. */}
          <div className="relative min-h-0 flex-1">
            {sessions.map((s) => (
              <div
                key={s.id}
                className={cn("absolute inset-0", s.id === activeId ? "block" : "hidden")}
              >
                <TerminalView
                  session={s}
                  active={open && s.id === activeId}
                  onShortcut={onShortcut}
                  onStatus={(a) => setAlive(s.id, a)}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

/** Header button that opens/closes the dock. */
export function TerminalToggle() {
  const { open, sessions, toggle } = useTerminal();
  return (
    <Button
      variant={open ? "secondary" : "ghost"}
      size="icon"
      className="relative size-7"
      onClick={toggle}
      aria-expanded={open}
      aria-label="Terminal"
      title="Terminal"
    >
      <TerminalSquare className="size-3.5" />
      {sessions.length > 1 && (
        <span className="absolute -right-0.5 -top-0.5 rounded bg-muted px-1 text-[10px] tabular-nums text-muted-foreground">
          {sessions.length}
        </span>
      )}
    </Button>
  );
}
