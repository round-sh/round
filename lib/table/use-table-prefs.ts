"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Per-table column preferences — visibility, width, and order — persisted to
 * localStorage. The persistence shape is a superset of what `DataGrid` already
 * wrote (`{ sizing, order }` under `grid:{id}`), so existing saved layouts load
 * untouched and simply gain an absent → empty `hidden`.
 *
 * The hook is headless: it owns no rendering. Bespoke tables read `sizing`/
 * `order`/`hidden` directly; TanStack tables wire `setSizing`/`setOrder` into
 * `onColumnSizingChange`/`onColumnOrderChange` (both accept the updater-or-value
 * form TanStack passes) and derive `columnVisibility` from `hidden`.
 */
export interface TablePrefsPersisted {
  sizing?: Record<string, number>;
  order?: string[];
  hidden?: string[];
}

type Updater<T> = T | ((old: T) => T);
function applyUpdater<T>(next: Updater<T>, old: T): T {
  return typeof next === "function" ? (next as (o: T) => T)(old) : next;
}

export interface UseTablePrefsArgs {
  /** Stable per table — used as the localStorage key (`grid:{tableId}`). */
  tableId: string;
  /** Column ids in natural order. Seeds order and prunes stale persisted ids. */
  columnIds: string[];
  /** Columns that can never be hidden or reordered (toggles become no-ops). */
  lockedIds?: string[];
}

export interface TablePrefs {
  hidden: Set<string>;
  isVisible: (id: string) => boolean;
  toggleVisibility: (id: string) => void;
  setHidden: (ids: Iterable<string>) => void;
  order: string[];
  setOrder: (next: Updater<string[]>) => void;
  reorder: (from: string, to: string) => void;
  sizing: Record<string, number>;
  setSizing: (next: Updater<Record<string, number>>) => void;
  setWidth: (id: string, px: number) => void;
  reset: () => void;
}

const key = (tableId: string) => `grid:${tableId}`;

/** Window-guarded read — returns {} on the server (and on parse failure). */
function loadPersist(tableId: string): TablePrefsPersisted {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(key(tableId)) ?? "{}") as TablePrefsPersisted;
  } catch {
    return {};
  }
}

/** Known ids first (in their saved order), then any new ids appended. */
function reconcileOrder(saved: string[], columnIds: string[]): string[] {
  const known = saved.filter((id) => columnIds.includes(id));
  return [...known, ...columnIds.filter((id) => !known.includes(id))];
}

export function useTablePrefs({ tableId, columnIds, lockedIds }: UseTablePrefsArgs): TablePrefs {
  const locked = useMemo(() => new Set(lockedIds ?? []), [lockedIds]);

  // Start empty so the first client render matches the server (which has no
  // localStorage) — otherwise persisted widths/order diverge and React reports a
  // hydration mismatch. Persisted prefs are loaded in the mount effect below.
  const [orderState, setOrderState] = useState<string[]>([]);
  const [sizing, setSizingState] = useState<Record<string, number>>({});
  const [hiddenState, setHiddenState] = useState<Set<string>>(() => new Set());
  // Gates the write-back: stays false until persisted prefs are loaded, so the
  // initial empty state never clobbers what's in storage.
  const [hydrated, setHydrated] = useState(false);

  // After mount (client only), pull persisted prefs in and arm the write-back.
  // Re-runs if the table identity changes.
  useEffect(() => {
    const persisted = loadPersist(tableId);
    setOrderState(persisted.order ?? []);
    setSizingState(persisted.sizing ?? {});
    setHiddenState(new Set(persisted.hidden ?? []));
    setHydrated(true);
  }, [tableId]);

  // Write back on change, but only once persisted prefs have been loaded.
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        key(tableId),
        JSON.stringify({ sizing, order: orderState, hidden: [...hiddenState] }),
      );
    } catch {
      /* storage full / unavailable — prefs stay in-memory for the session */
    }
  }, [tableId, sizing, orderState, hiddenState, hydrated]);

  // Reconcile against the live column set so added/removed columns behave.
  const order = useMemo(() => reconcileOrder(orderState, columnIds), [orderState, columnIds]);
  const hidden = useMemo(() => {
    const s = new Set<string>();
    for (const id of hiddenState) if (columnIds.includes(id) && !locked.has(id)) s.add(id);
    return s;
  }, [hiddenState, columnIds, locked]);

  const isVisible = useCallback((id: string) => locked.has(id) || !hidden.has(id), [locked, hidden]);

  const toggleVisibility = useCallback(
    (id: string) => {
      if (locked.has(id)) return;
      setHiddenState((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [locked],
  );

  const setHidden = useCallback((ids: Iterable<string>) => setHiddenState(new Set(ids)), []);

  const setOrder = useCallback(
    (next: Updater<string[]>) =>
      setOrderState((prev) => applyUpdater(next, reconcileOrder(prev, columnIds))),
    [columnIds],
  );

  const reorder = useCallback(
    (from: string, to: string) => {
      if (from === to || locked.has(from)) return;
      setOrderState((prev) => {
        const cur = reconcileOrder(prev, columnIds);
        const fi = cur.indexOf(from);
        const ti = cur.indexOf(to);
        if (fi < 0 || ti < 0) return prev;
        const nextArr = cur.slice();
        nextArr.splice(fi, 1);
        nextArr.splice(ti, 0, from);
        return nextArr;
      });
    },
    [columnIds, locked],
  );

  const setSizing = useCallback(
    (next: Updater<Record<string, number>>) => setSizingState((prev) => applyUpdater(next, prev)),
    [],
  );
  const setWidth = useCallback(
    (id: string, px: number) => setSizingState((prev) => ({ ...prev, [id]: px })),
    [],
  );

  const reset = useCallback(() => {
    setOrderState([]);
    setSizingState({});
    setHiddenState(new Set());
    try {
      window.localStorage.removeItem(key(tableId));
    } catch {
      /* ignore */
    }
  }, [tableId]);

  return {
    hidden,
    isVisible,
    toggleVisibility,
    setHidden,
    order,
    setOrder,
    reorder,
    sizing,
    setSizing,
    setWidth,
    reset,
  };
}
