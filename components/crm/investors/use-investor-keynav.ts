"use client";

import { useCallback } from "react";

import { isTypingTarget, useKeydownListener } from "@/hooks/use-keydown-listener";

import type { InvestorRow } from "./investors-table";

/**
 * The investors keyboard sweep, lifted out of the shell. A Superhuman/Linear
 * triage without a command palette: j/k move a focus cursor over the visible
 * rows (and drive the open sheet in place), Enter opens, '/' jumps to search,
 * 'e' enriches the focused row, Escape backs out. Suppressed while an
 * input/select/textarea or a blocking dialog owns focus.
 *
 * Behaviour matches the original inline `useEffect`: the typing/dialog guard is
 * keyed off `document.activeElement` (not the event target), and Escape fires
 * even while typing — so the listener must not pre-filter typed keys.
 */
export function useInvestorKeynav({
  visibleRows,
  focusedId,
  selectedId,
  selectionSize,
  busy,
  canEnrich,
  setFocusedId,
  setSelectedId,
  clearSelection,
  onEnrich,
}: {
  visibleRows: InvestorRow[];
  focusedId: number | null;
  selectedId: number | null;
  selectionSize: number;
  busy: boolean;
  canEnrich: boolean;
  setFocusedId: (id: number | null) => void;
  setSelectedId: (id: number | null) => void;
  clearSelection: () => void;
  onEnrich: (row: InvestorRow) => void;
}): void {
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = isTypingTarget(el);
      // A dialog/sheet (enrichment review, add) owns focus — don't hijack keys.
      const inDialog = el?.closest('[role="dialog"]') != null;
      // The investor sheet is the exception: j/k are meant to sweep it in place,
      // so a dialog only blocks navigation when it ISN'T the open sheet.
      const inBlockingDialog = inDialog && selectedId == null;

      if (e.key === "/" && !typing && !inDialog) {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>(
          'input[aria-label="Search investors by name, contact, or notes"]',
        );
        search?.focus();
        return;
      }

      if (e.key === "Escape") {
        // Esc closes the sheet first, then clears the bulk selection.
        if (selectedId != null) setSelectedId(null);
        else if (selectionSize > 0) clearSelection();
        else setFocusedId(null);
        return;
      }

      if (typing || inBlockingDialog || busy) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (visibleRows.length === 0) return;

      const curIndex = focusedId == null ? -1 : visibleRows.findIndex((r) => r.id === focusedId);

      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const nextIndex = curIndex < 0 ? 0 : Math.min(curIndex + 1, visibleRows.length - 1);
        const id = visibleRows[nextIndex].id;
        setFocusedId(id);
        if (selectedId != null) setSelectedId(id);
        return;
      }
      if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prevIndex = curIndex < 0 ? 0 : Math.max(curIndex - 1, 0);
        const id = visibleRows[prevIndex].id;
        setFocusedId(id);
        if (selectedId != null) setSelectedId(id);
        return;
      }
      if (e.key === "Enter" && focusedId != null) {
        e.preventDefault();
        setSelectedId(focusedId);
        return;
      }
      if (e.key === "e" && focusedId != null && canEnrich) {
        e.preventDefault();
        const row = visibleRows.find((r) => r.id === focusedId);
        if (row) onEnrich(row);
      }
    },
    [
      visibleRows,
      focusedId,
      selectedId,
      selectionSize,
      busy,
      canEnrich,
      setFocusedId,
      setSelectedId,
      clearSelection,
      onEnrich,
    ],
  );
  // The handler does its own typing guard (the original keyed off
  // document.activeElement, and Escape must fire even while typing), so the
  // listener must not pre-filter typed keys.
  useKeydownListener(onKey, { ignoreWhenTyping: false });
}
