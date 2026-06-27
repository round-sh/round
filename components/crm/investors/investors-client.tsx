"use client";

import { useCallback, useMemo, useOptimistic, useState, useTransition } from "react";

import { createInvestor, setInvestorStarred } from "@/app/(app)/crm/investors/actions";
import { updateInvestorStatus } from "@/app/(app)/crm/pipeline/actions";
import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { NoticeBar, type Notice } from "@/components/crm/pipeline/notice-bar";
import { ColumnSettingsMenu } from "@/components/ui/column-settings-menu";
import { useTablePrefs } from "@/lib/table/use-table-prefs";

import { AddInvestorDialog, type AddInvestorInput } from "./add-investor-dialog";
import { TodayRail } from "./today-rail";
import { EnrichmentRunDialog } from "./enrichment-run-dialog";
import { EnrichmentReviewQueue } from "./enrichment-review-queue";
import {
  deriveStatusOptions,
  deriveStatusVocab,
  deriveTypeOptions,
  filterAndSortInvestors,
} from "./filter-investors";
import {
  INVESTOR_COLUMN_IDS,
  INVESTOR_COLUMN_META,
  INVESTOR_LOCKED_COLUMN_IDS,
  InvestorsTable,
  type InvestorRow,
  type SortKey,
  type SortState,
} from "./investors-table";
import {
  EMPTY_INVESTOR_FILTERS,
  InvestorsToolbar,
  investorFiltersActive,
  type InvestorFilters,
  type SignalFacet,
} from "./investors-toolbar";
import { InvestorsSelectionBar } from "./selection-bar";
import { useEnrichmentRunner } from "./use-enrichment-runner";
import { useInvestorKeynav } from "./use-investor-keynav";

/**
 * Client shell for the investors page. Owns search/filter/sort (client-side —
 * the whole list is already here), checkbox selection, the add dialog, and the
 * keyboard triage. The enrichment flow (single stepper run, bulk progress, and
 * the field-by-field review queue) lives in `useEnrichmentRunner`; the
 * filter/sort/derivation logic lives in `filter-investors`.
 */
export function InvestorsClient({
  rows,
  capabilities,
}: {
  rows: InvestorRow[];
  capabilities: { exa: boolean; anthropic: boolean };
}) {
  const [, startTransition] = useTransition();
  // Stars + inline stage changes apply instantly; the server action +
  // revalidate catch up behind. One reducer keyed by which field moved.
  const [optimisticRows, applyPatch] = useOptimistic(
    rows,
    (
      state: InvestorRow[],
      move: { id: number; starred?: boolean; status?: string },
    ) =>
      state.map((r) =>
        r.id === move.id
          ? {
              ...r,
              ...(move.starred !== undefined ? { starred: move.starred } : {}),
              ...(move.status !== undefined ? { status: move.status } : {}),
            }
          : r,
      ),
  );

  const [filters, setFilters] = useState<InvestorFilters>(EMPTY_INVESTOR_FILTERS);
  const [sort, setSort] = useState<SortState>({ key: "rank", dir: "asc" });
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Row under the keyboard cursor (j/k sweep). Drives the table ring + which
  // row Enter/e act on; null until the first nav key.
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Stable anchor for deterministic signals so every row + the rail agree on
  // "today"; recomputed only across renders, not per row.
  const now = useMemo(() => new Date(), []);

  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);

  // Bumped when an approval lands so an open sheet refetches its detail.
  const [sheetRefresh, setSheetRefresh] = useState(0);
  const bumpSheet = useCallback(() => setSheetRefresh((n) => n + 1), []);
  const pushNotice = useCallback((n: Notice) => setNotice(n), []);

  const enrich = useEnrichmentRunner({ onNotice: pushNotice, onSheetRefresh: bumpSheet });
  const singleRun = enrich.run.mode === "single" ? enrich.run : null;

  const typeOptions = useMemo(() => deriveTypeOptions(optimisticRows), [optimisticRows]);
  const statusOptions = useMemo(() => deriveStatusOptions(optimisticRows), [optimisticRows]);
  // The inline Select can move a row TO any canonical status, plus any custom
  // status already in the data — so it offers the full vocabulary, not just
  // statuses currently present.
  const statusVocab = useMemo(() => deriveStatusVocab(optimisticRows), [optimisticRows]);

  // Per-table column prefs: width (resize), visibility (show/hide), order
  // (reorder), persisted to localStorage under `grid:investors`.
  const prefs = useTablePrefs({
    tableId: "investors",
    columnIds: INVESTOR_COLUMN_IDS,
    lockedIds: INVESTOR_LOCKED_COLUMN_IDS,
  });
  const columnItems = useMemo(() => {
    const meta = new Map(INVESTOR_COLUMN_META.map((m) => [m.id, m]));
    return prefs.order
      .map((id) => meta.get(id))
      .filter((m): m is (typeof INVESTOR_COLUMN_META)[number] => Boolean(m));
  }, [prefs.order]);

  const filtersActive = investorFiltersActive(filters);

  const visibleRows = useMemo(
    () => filterAndSortInvestors(optimisticRows, filters, sort, now),
    [optimisticRows, filters, sort, now],
  );

  function onSort(key: SortKey) {
    setSort((prev) => {
      if (prev.key === key) return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
      return { key, dir: key === "fit" ? "desc" : "asc" }; // higher fit first feels right
    });
  }

  function toggleStar(row: InvestorRow) {
    const next = !row.starred;
    startTransition(async () => {
      applyPatch({ id: row.id, starred: next });
      const res = await setInvestorStarred(row.id, next);
      if (!res.ok) setNotice({ tone: "error", text: res.error ?? "The star didn't save." });
    });
  }

  /** Inline stage change from the table — same server path the board uses. */
  function moveStatus(row: InvestorRow, status: string) {
    if (status === row.status) return;
    startTransition(async () => {
      applyPatch({ id: row.id, status });
      const res = await updateInvestorStatus(row.id, status);
      if (!res.ok) setNotice({ tone: "error", text: res.error ?? "The status didn't save." });
      else setSheetRefresh((n) => n + 1);
    });
  }

  function toggleSelect(id: number) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelection((prev) => {
      const allVisible = visibleRows.length > 0 && visibleRows.every((r) => prev.has(r.id));
      return allVisible ? new Set<number>() : new Set(visibleRows.map((r) => r.id));
    });
  }

  function startSingleEnrich(id: number, name: string, type?: string | null, logoSrc?: string | null) {
    void enrich.startSingle(id, name, type, logoSrc);
  }

  function startBulkEnrich() {
    const targets = visibleRows.filter((r) => selection.has(r.id));
    if (targets.length === 0) return;
    setSelection(new Set());
    void enrich.startBulk(targets);
  }

  // ─── Add flow ─────────────────────────────────────────────────────────────

  async function handleAdd(input: AddInvestorInput, doEnrich: boolean) {
    setAddBusy(true);
    const res = await createInvestor(input);
    setAddBusy(false);
    if (!res.ok) {
      setNotice({ tone: "error", text: res.error ?? "The investor didn't save." });
      return;
    }
    setAddOpen(false);
    if (res.warning) setNotice({ tone: "warning", text: res.warning });
    else if (!doEnrich) setNotice({ tone: "default", text: `Added ${input.name}.` });
    if (doEnrich && res.id != null) startSingleEnrich(res.id, input.name, input.type);
  }

  // Keyboard triage (j/k sweep, '/' search, Enter open, 'e' enrich, Escape).
  const clearSelection = useCallback(() => setSelection(new Set()), []);
  useInvestorKeynav({
    visibleRows,
    focusedId,
    selectedId,
    selectionSize: selection.size,
    busy: enrich.busy,
    canEnrich: capabilities.exa,
    setFocusedId,
    setSelectedId,
    clearSelection,
    onEnrich: (row) => startSingleEnrich(row.id, row.name, row.type, row.logoSrc),
  });

  // The sweep's prev/next over the current view — wired into the sheet so the
  // table surface gets the board's triage chevrons too.
  const sheetIndex = selectedId == null ? -1 : visibleRows.findIndex((r) => r.id === selectedId);

  return (
    <div className="relative flex flex-col gap-3">
      <InvestorsToolbar
        filters={filters}
        onChange={setFilters}
        typeOptions={typeOptions}
        statusOptions={statusOptions}
        visibleCount={visibleRows.length}
        totalCount={optimisticRows.length}
        selectedCount={selection.size}
        canEnrich={capabilities.exa}
        onEnrich={() => startBulkEnrich()}
        onAdd={() => setAddOpen(true)}
        columnsMenu={
          <ColumnSettingsMenu
            columns={columnItems}
            hidden={prefs.hidden}
            onToggle={prefs.toggleVisibility}
            onReset={prefs.reset}
          />
        }
      />

      <TodayRail
        rows={visibleRows}
        now={now}
        active={filters.signal}
        onPick={(facet: SignalFacet) =>
          setFilters((prev) => ({
            ...prev,
            signal: prev.signal === facet ? "all" : facet,
          }))
        }
      />

      <InvestorsTable
        rows={visibleRows}
        prefs={prefs}
        sort={sort}
        onSort={onSort}
        selection={selection}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        onOpen={setSelectedId}
        onToggleStar={toggleStar}
        onEnrich={(row) => startSingleEnrich(row.id, row.name, row.type, row.logoSrc)}
        onMove={moveStatus}
        statusOptions={statusVocab}
        now={now}
        focusedId={focusedId}
        canEnrich={capabilities.exa}
        filtersActive={filtersActive}
        totalCount={optimisticRows.length}
        onAddInvestor={() => setAddOpen(true)}
        onClearFilters={() => setFilters(EMPTY_INVESTOR_FILTERS)}
      />

      {selection.size > 0 || enrich.run.mode === "bulk" ? (
        <InvestorsSelectionBar
          count={selection.size}
          progress={enrich.run.mode === "bulk" ? enrich.run.progress : null}
          canEnrich={capabilities.exa}
          onEnrich={() => startBulkEnrich()}
          onClear={() => setSelection(new Set())}
          onCancel={enrich.cancel}
        />
      ) : (
        <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
      )}

      <AddInvestorDialog
        open={addOpen}
        canEnrich={capabilities.exa}
        busy={addBusy}
        onOpenChange={setAddOpen}
        onSubmit={handleAdd}
      />

      <EnrichmentRunDialog run={singleRun} onCancel={enrich.cancel} />

      <EnrichmentReviewQueue
        current={enrich.currentReview}
        index={enrich.reviewIndex}
        total={enrich.reviewTotal}
        busy={enrich.reviewBusy}
        onApprove={(accepted) => void enrich.approveCurrent(accepted)}
        onReject={() => void enrich.rejectCurrent()}
      />

      <InvestorSheet
        key={selectedId ?? "sheet-none"}
        investorId={selectedId}
        refreshToken={sheetRefresh}
        onEnrich={
          capabilities.exa
            ? () => {
                const row = optimisticRows.find((r) => r.id === selectedId);
                if (row && !enrich.busy) startSingleEnrich(row.id, row.name, row.type, row.logoSrc);
              }
            : undefined
        }
        onPrev={
          sheetIndex > 0
            ? () => {
                const id = visibleRows[sheetIndex - 1].id;
                setSelectedId(id);
                setFocusedId(id);
              }
            : undefined
        }
        onNext={
          sheetIndex >= 0 && sheetIndex < visibleRows.length - 1
            ? () => {
                const id = visibleRows[sheetIndex + 1].id;
                setSelectedId(id);
                setFocusedId(id);
              }
            : undefined
        }
        index={sheetIndex >= 0 ? sheetIndex : undefined}
        total={visibleRows.length}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      />
    </div>
  );
}
