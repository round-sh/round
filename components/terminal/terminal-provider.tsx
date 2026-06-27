"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

export type TermSession = {
  id: string;
  n: number;
  /** Whether the shell backing this session is currently running (vs ended/history-only). */
  alive: boolean;
  /** True for a tab the founder just opened — tells the view to spawn a shell on connect. */
  fresh: boolean;
  /** A command to drop into the PTY once its socket connects (sent once). */
  initialCommand?: string;
  /** When true, the initial command auto-runs (trailing Enter); otherwise it's pre-filled. */
  autoRun?: boolean;
};

type TerminalCtx = {
  open: boolean;
  sessions: TermSession[];
  activeId: string | null;
  /** Toggle the dock; opening with no sessions starts one. */
  toggle: () => void;
  /** Collapse the dock but keep sessions (shells) alive. */
  closeDock: () => void;
  /** Spawn a new terminal session and focus it. */
  newSession: () => void;
  /** Close one session (kills its shell + drops its history); collapses the dock if it was the last. */
  closeSession: (id: string) => void;
  setActive: (id: string) => void;
  /** Move the active session by +1 / -1 (wraps). */
  cycle: (dir: number) => void;
  /** Report a session's shell liveness up from its view (drives the tab indicator). */
  setAlive: (id: string, alive: boolean) => void;
};

const Ctx = createContext<TerminalCtx | null>(null);

/** localStorage key for the persisted tab list — survives page refresh. */
const STORAGE_KEY = "round:terminal:sessions";

type StoredState = {
  sessions?: Array<{ id: string; n: number }>;
  activeId?: string | null;
  open?: boolean;
};

/** Stable, reload-surviving id (the old `t${n}` counter collided across reloads). */
function genId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `t-${crypto.randomUUID()}`;
  }
  return `t-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useTerminal(): TerminalCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTerminal must be used within <TerminalProvider>");
  return ctx;
}

/**
 * Owns the terminal dock's open state and its list of sessions, shared between
 * the header toggle and the right-side dock. Each session maps to one xterm +
 * a server-side shell that outlives the socket: the tab list is persisted to
 * localStorage and reconciled against the server session registry on mount, so
 * a refresh restores the tabs and their live shells (with scrollback) rather
 * than losing them. Sessions are torn down only when explicitly closed.
 */
export function TerminalProvider({ children }: { children: React.ReactNode }) {
  const [sessions, setSessions] = useState<TermSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const hydrated = useRef(false);

  // Hydrate once on mount: read the persisted tab list, then reconcile against
  // the server registry (source of truth for which shells are actually alive).
  useEffect(() => {
    let cancelled = false;
    let stored: StoredState = {};
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) stored = JSON.parse(raw) as StoredState;
    } catch {
      /* corrupt/full storage — start empty */
    }
    const local = Array.isArray(stored.sessions) ? stored.sessions : [];

    (async () => {
      let server: Array<{ id: string; n: number; alive: boolean }> = [];
      try {
        const res = await fetch("/api/terminal/sessions");
        if (res.ok) server = await res.json();
      } catch {
        /* server not reachable — fall back to the local list (all shown ended) */
      }
      if (cancelled) return;

      const byId = new Map<string, TermSession>();
      for (const s of local) byId.set(s.id, { id: s.id, n: s.n, alive: false, fresh: false });
      for (const s of server) {
        const ex = byId.get(s.id);
        if (ex) ex.alive = s.alive;
        else byId.set(s.id, { id: s.id, n: s.n, alive: s.alive, fresh: false });
      }
      const list = [...byId.values()].sort((a, b) => a.n - b.n);

      setSessions(list);
      setActiveId(
        stored.activeId && byId.has(stored.activeId)
          ? stored.activeId
          : (list[0]?.id ?? null),
      );
      setOpen(Boolean(stored.open) && list.length > 0);
      hydrated.current = true;
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist the tab list after hydration so a refresh can restore it. Only the
  // id + number are stored; liveness and scrollback come from the server.
  useEffect(() => {
    if (!hydrated.current) return;
    try {
      const payload: StoredState = {
        sessions: sessions.map(({ id, n }) => ({ id, n })),
        activeId,
        open,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* storage full/unavailable — tabs just won't persist this change */
    }
  }, [sessions, activeId, open]);

  const newSession = () => {
    const n = sessions.reduce((m, s) => Math.max(m, s.n), 0) + 1;
    const s: TermSession = { id: genId(), n, alive: false, fresh: true };
    setSessions((prev) => [...prev, s]);
    setActiveId(s.id);
    setOpen(true);
  };

  const closeSession = (id: string) => {
    const idx = sessions.findIndex((s) => s.id === id);
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    if (activeId === id) {
      setActiveId(next.length ? next[Math.min(idx, next.length - 1)].id : null);
    }
    if (next.length === 0) setOpen(false);
    // Kill the shell + drop its persisted history on the server. Works for an
    // ended session too (no live socket to send a close frame through).
    void fetch(`/api/terminal/sessions?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch(() => {});
  };

  const setAlive = (id: string, alive: boolean) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? (s.alive === alive ? s : { ...s, alive }) : s)),
    );
  };

  const toggle = () => {
    if (open) {
      setOpen(false);
    } else if (sessions.length === 0) {
      newSession();
    } else {
      setOpen(true);
    }
  };

  const cycle = (dir: number) => {
    if (sessions.length < 2 || !activeId) return;
    const i = sessions.findIndex((s) => s.id === activeId);
    const j = (i + dir + sessions.length) % sessions.length;
    setActiveId(sessions[j].id);
  };

  return (
    <Ctx.Provider
      value={{
        open,
        sessions,
        activeId,
        toggle,
        closeDock: () => setOpen(false),
        newSession,
        closeSession,
        setActive: setActiveId,
        cycle,
        setAlive,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
