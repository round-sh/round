"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  GripVertical,
  MoreHorizontal,
  Plus,
  Sparkles,
  Star,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { copyToClipboard } from "@/lib/clipboard";
import {
  AGE_DOT_CLASS,
  ageDotTitle,
  investorSignalState,
} from "@/lib/crm/signals";
import {
  FALLBACK_STATUS_STYLE,
  FALLBACK_TIER_STYLE,
  STATUS_STYLES,
  TIER_STYLES,
} from "@/lib/crm/stages";
import type { TablePrefs } from "@/lib/table/use-table-prefs";
import { cn } from "@/lib/utils";

/** Serializable row DTO — logoSrc pre-resolved server-side (page.tsx). */
export type InvestorRow = {
  id: number;
  rank: number | null;
  tier: string | null;
  name: string;
  type: string | null;
  /** Legacy free-text contact prose — fallback when `people` is empty. */
  contact: string | null;
  /** Structured people at this org, primary first. */
  people: { name: string; email: string | null }[];
  website: string | null;
  link: string | null;
  linkedin: string | null;
  xHandle: string | null;
  checkSize: string | null;
  fundVintage: string | null;
  fit: number | null;
  about: string | null;
  whyFit: string | null;
  notes: string | null;
  status: string;
  starred: boolean;
  // Deterministic-signal inputs (see lib/crm/signals.ts).
  lastContactAt: string | null;
  nextActionDueAt: string | null;
  nextAction: string | null;
  committedAmount: number | null;
  signalsFetchedAt: string | null;
  /** An open agent proposal touches this investor (review queue). */
  hasPendingProposal: boolean;
  logoSrc: string | null;
};

export type SortKey = "rank" | "tier" | "name" | "type" | "fit" | "status";
export type SortState = { key: SortKey; dir: "asc" | "desc" };

/** Stop a link-out / control click from also opening the detail sheet. */
function stop(e: React.MouseEvent) {
  e.stopPropagation();
}

type SignalState = ReturnType<typeof investorSignalState>;

/** Shared header state — sort + select-all — handed to every column header. */
type HeaderCtx = {
  sort: SortState;
  onSort: (key: SortKey) => void;
  allVisibleSelected: boolean;
  onToggleSelectAll: () => void;
};

/** Per-row state + handlers threaded into a column's cell renderer. */
type CellCtx = {
  index: number;
  selected: boolean;
  signal: SignalState;
  flashId: number | null;
  statusOptions: string[];
  canEnrich: boolean;
  onToggleSelect: (id: number) => void;
  onToggleStar: (row: InvestorRow) => void;
  onMove: (row: InvestorRow, status: string) => void;
  onEnrich: (row: InvestorRow) => void;
  onOpen: (id: number) => void;
};

type ColumnSpec = {
  id: string;
  /** Human label for the "Columns" menu. */
  label: string;
  sortKey?: SortKey;
  /** Always visible, never reordered/resized (rank/checkbox + row actions). */
  locked?: boolean;
  align?: "right";
  defaultWidth: number;
  minWidth: number;
  /** Control region — the cell `<td>` swallows clicks so they don't open the sheet. */
  guard?: boolean;
  thClassName?: string;
  tdClassName?: string;
  headerAriaLabel?: string;
  title?: (row: InvestorRow) => string | undefined;
  header: (ctx: HeaderCtx) => React.ReactNode;
  cell: (row: InvestorRow, ctx: CellCtx) => React.ReactNode;
};

/** Inner content of a sortable header (the `<th>` wrapper is rendered by the table). */
function sortContent(label: string, k: SortKey, ctx: HeaderCtx) {
  const active = ctx.sort.key === k;
  return (
    <button
      type="button"
      onClick={() => ctx.onSort(k)}
      className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}
    >
      {label}
      {active && (ctx.sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );
}

/**
 * The investors columns as data. Each spec owns its bespoke header + cell so the
 * table can render any visible subset in any order at any width. Sorting stays
 * client-owned (rows arrive pre-sorted); only sizing/visibility/order are driven
 * by the prefs hook.
 */
const COLUMNS: ColumnSpec[] = [
  {
    id: "select",
    label: "Rank & select",
    locked: true,
    guard: true,
    defaultWidth: 84,
    minWidth: 84,
    thClassName: "py-2 pl-3 pr-1",
    tdClassName: "py-1.5 pl-3 pr-1",
    header: (ctx) => (
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={ctx.allVisibleSelected}
          onChange={ctx.onToggleSelectAll}
          aria-label="Select all visible investors"
          className="size-3.5 cursor-pointer accent-[var(--primary)]"
        />
        <button
          type="button"
          onClick={() => ctx.onSort("rank")}
          className={cn(
            "inline-flex items-center gap-0.5 hover:text-foreground",
            ctx.sort.key === "rank" && "text-foreground",
          )}
        >
          #
          {ctx.sort.key === "rank" &&
            (ctx.sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
        </button>
      </div>
    ),
    cell: (row, ctx) => (
      <div className="flex items-center gap-1.5">
        <span className="relative flex size-4 shrink-0 items-center justify-center">
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center text-[11px] tabular-nums text-muted-foreground transition-opacity",
              ctx.selected ? "opacity-0" : "opacity-100 group-hover:opacity-0",
            )}
            aria-hidden
          >
            {ctx.index + 1}
          </span>
          <input
            type="checkbox"
            checked={ctx.selected}
            onChange={() => ctx.onToggleSelect(row.id)}
            aria-label={`Select ${row.name}`}
            className={cn(
              "size-3.5 cursor-pointer accent-[var(--primary)] transition-opacity focus-visible:opacity-100",
              ctx.selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
            )}
          />
        </span>
        <button
          type="button"
          onClick={() => ctx.onToggleStar(row)}
          title={row.starred ? "Remove from shortlist" : "Add to shortlist"}
          aria-label={`${row.starred ? "Unstar" : "Star"} ${row.name}`}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded hover:bg-muted"
        >
          <Star
            className={
              row.starred
                ? "size-3.5 fill-amber-400 text-amber-400"
                : "size-3.5 text-muted-foreground/30 hover:text-muted-foreground"
            }
          />
        </button>
        <span
          title={ageDotTitle(ctx.signal.daysQuiet)}
          aria-label={ageDotTitle(ctx.signal.daysQuiet)}
          className={cn("size-2 shrink-0 rounded-full motion-safe:transition-colors", AGE_DOT_CLASS[ctx.signal.ageDot])}
        />
      </div>
    ),
  },
  {
    id: "name",
    label: "Investor",
    sortKey: "name",
    defaultWidth: 220,
    minWidth: 140,
    tdClassName: "font-medium text-foreground",
    title: (row) => row.whyFit ?? undefined,
    header: (ctx) => sortContent("Investor", "name", ctx),
    cell: (row) => (
      <span className="flex items-center gap-2.5">
        <InvestorAvatarClient
          name={row.name}
          logoSrc={row.logoSrc}
          className="h-6 w-6 shrink-0 rounded-md text-[10px] object-contain"
        />
        <span className="truncate">{row.name}</span>
      </span>
    ),
  },
  {
    id: "tier",
    label: "Tier",
    sortKey: "tier",
    defaultWidth: 80,
    minWidth: 64,
    header: (ctx) => sortContent("Tier", "tier", ctx),
    cell: (row) => {
      const tier = row.tier ?? "—";
      return (
        <span
          className={cn(
            "inline-flex h-5 min-w-5 items-center justify-center rounded px-1.5 text-xs font-medium",
            TIER_STYLES[tier] ?? FALLBACK_TIER_STYLE,
          )}
        >
          {tier}
        </span>
      );
    },
  },
  {
    id: "type",
    label: "Type",
    sortKey: "type",
    defaultWidth: 130,
    minWidth: 90,
    tdClassName: "truncate text-muted-foreground",
    title: (row) => row.type ?? undefined,
    header: (ctx) => sortContent("Type", "type", ctx),
    cell: (row) => row.type,
  },
  {
    id: "contact",
    label: "Contact",
    defaultWidth: 170,
    minWidth: 110,
    tdClassName: "truncate text-muted-foreground",
    title: (row) =>
      row.people.length > 0
        ? row.people.map((p) => p.name).join(", ")
        : row.contact ?? undefined,
    header: () => "Contact",
    cell: (row) => {
      if (row.people.length === 0) return row.contact;
      const shown = row.people.slice(0, 2);
      const extra = row.people.length - shown.length;
      return (
        <span className="flex items-center gap-1">
          {shown.map((p, i) => (
            <span key={i} className="truncate rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
              {p.name}
            </span>
          ))}
          {extra > 0 && <span className="shrink-0 text-xs text-muted-foreground">+{extra}</span>}
        </span>
      );
    },
  },
  {
    id: "links",
    label: "Links",
    defaultWidth: 110,
    minWidth: 90,
    header: () => "Links",
    cell: (row) => {
      const site = row.website ?? row.link;
      return (
        <span className="inline-flex items-center gap-1.5">
          {site && (
            <a
              href={site}
              target="_blank"
              rel="noreferrer"
              title={`Website — ${site}`}
              onClick={stop}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Globe className="h-3.5 w-3.5" />
            </a>
          )}
          {row.linkedin && (
            <a
              href={row.linkedin}
              target="_blank"
              rel="noreferrer"
              title={`LinkedIn — ${row.linkedin}`}
              onClick={stop}
              className="inline-flex h-5 w-5 items-center justify-center rounded bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              in
            </a>
          )}
          {row.xHandle && (
            <a
              href={`https://x.com/${row.xHandle}`}
              target="_blank"
              rel="noreferrer"
              title={`X — @${row.xHandle}`}
              onClick={stop}
              className="inline-flex h-5 w-5 items-center justify-center rounded bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              𝕏
            </a>
          )}
        </span>
      );
    },
  },
  {
    id: "check",
    label: "Check",
    defaultWidth: 120,
    minWidth: 80,
    tdClassName: "truncate tabular-nums text-muted-foreground",
    title: (row) => row.checkSize ?? undefined,
    header: () => "Check",
    cell: (row) => row.checkSize,
  },
  {
    id: "lastRaised",
    label: "Last raised",
    defaultWidth: 160,
    minWidth: 100,
    tdClassName: "truncate text-muted-foreground",
    title: (row) => row.fundVintage ?? undefined,
    header: () => "Last raised",
    cell: (row) => row.fundVintage,
  },
  {
    id: "fit",
    label: "Fit",
    sortKey: "fit",
    defaultWidth: 96,
    minWidth: 72,
    header: (ctx) => sortContent("Fit", "fit", ctx),
    cell: (row) =>
      row.fit != null ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="tabular-nums text-foreground">{row.fit}</span>
          <span className="h-1 w-8 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-primary/70"
              style={{ width: `${Math.min(10, Math.max(0, row.fit)) * 10}%` }}
            />
          </span>
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "status",
    label: "Status",
    sortKey: "status",
    guard: true,
    defaultWidth: 200,
    minWidth: 150,
    header: (ctx) => sortContent("Status", "status", ctx),
    cell: (row, ctx) => (
      <div className="flex items-center gap-1.5">
        <Select value={row.status} onValueChange={(s) => ctx.onMove(row, s)}>
          <SelectTrigger
            size="sm"
            aria-label={`Status for ${row.name}`}
            className={cn(
              "h-6 gap-1 whitespace-nowrap rounded-full border-transparent px-2 py-0 text-xs shadow-none hover:border-border focus-visible:border-border data-[state=open]:border-border motion-safe:transition-transform",
              STATUS_STYLES[row.status] ?? FALLBACK_STATUS_STYLE,
              ctx.flashId === row.id && "motion-safe:animate-[status-flash_180ms_ease-out]",
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ctx.statusOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {ctx.signal.needsNextAction ? (
          <span
            title="No next action set"
            className="inline-flex items-center rounded-full border border-dashed px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            Set next action
          </span>
        ) : (
          ctx.signal.dueState !== "none" && (
            <Clock
              aria-label={ctx.signal.dueState === "overdue" ? "Next action overdue" : "Next action due today"}
              className={cn("size-3", ctx.signal.dueState === "overdue" ? "text-rose-500" : "text-amber-500")}
            />
          )
        )}
        {row.hasPendingProposal && (
          <span
            title="Agent proposal pending — review"
            aria-label="Agent proposal pending — review"
            className="inline-flex"
          >
            <Bot className="size-3.5 text-primary" />
          </span>
        )}
      </div>
    ),
  },
  {
    id: "actions",
    label: "Actions",
    locked: true,
    guard: true,
    align: "right",
    defaultWidth: 48,
    minWidth: 48,
    thClassName: "px-2 py-2",
    tdClassName: "px-2",
    headerAriaLabel: "Row actions",
    header: () => null,
    cell: (row, ctx) => {
      const site = row.website ?? row.link;
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-6 text-muted-foreground"
              aria-label={`Actions for ${row.name}`}
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => ctx.onOpen(row.id)}>Open</DropdownMenuItem>
            <DropdownMenuItem
              disabled={!ctx.canEnrich}
              onSelect={() => ctx.onEnrich(row)}
              title={ctx.canEnrich ? undefined : "Set EXA_API_KEY to enable enrichment"}
            >
              <Sparkles className="size-3.5" /> Enrich
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {site && (
              <DropdownMenuItem onSelect={() => window.open(site, "_blank")}>
                <ExternalLink className="size-3.5" /> Visit website
              </DropdownMenuItem>
            )}
            {row.linkedin && (
              <DropdownMenuItem onSelect={() => void copyToClipboard(row.linkedin!)}>
                <Copy className="size-3.5" /> Copy LinkedIn URL
              </DropdownMenuItem>
            )}
            {row.contact && (
              <DropdownMenuItem onSelect={() => void copyToClipboard(row.contact!)}>
                <Copy className="size-3.5" /> Copy contact
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    },
  },
];

/** Single source of truth for the prefs hook + the "Columns" menu. */
export const INVESTOR_COLUMN_IDS = COLUMNS.map((c) => c.id);
export const INVESTOR_LOCKED_COLUMN_IDS = COLUMNS.filter((c) => c.locked).map((c) => c.id);
export const INVESTOR_COLUMN_META = COLUMNS.map((c) => ({ id: c.id, label: c.label, locked: c.locked }));

/**
 * The ranked target list, controlled by InvestorsClient: rows arrive already
 * filtered + sorted, selection and sort state live in the parent. Column width,
 * visibility, and order are driven by `prefs` (persisted per table). Row click
 * opens the detail sheet; checkboxes drive bulk enrichment; the row menu and
 * link icons act without opening the sheet.
 */
export function InvestorsTable({
  rows,
  prefs,
  sort,
  onSort,
  selection,
  onToggleSelect,
  onToggleSelectAll,
  onOpen,
  onToggleStar,
  onEnrich,
  onMove,
  statusOptions,
  now,
  focusedId,
  canEnrich,
  filtersActive,
  totalCount,
  onAddInvestor,
  onClearFilters,
}: {
  rows: InvestorRow[];
  prefs: TablePrefs;
  sort: SortState;
  onSort: (key: SortKey) => void;
  selection: Set<number>;
  onToggleSelect: (id: number) => void;
  onToggleSelectAll: () => void;
  onOpen: (id: number) => void;
  onToggleStar: (row: InvestorRow) => void;
  onEnrich: (row: InvestorRow) => void;
  /** Inline stage change — same path the sheet uses, no open-sheet tax. */
  onMove: (row: InvestorRow, status: string) => void;
  /** Full ordered status vocabulary for the inline Select. */
  statusOptions: string[];
  /** Anchor for deterministic signals — passed once so every row agrees. */
  now: Date;
  /** Row driven by keyboard j/k focus (ring highlight), or null. */
  focusedId: number | null;
  canEnrich: boolean;
  filtersActive: boolean;
  totalCount: number;
  onAddInvestor: () => void;
  onClearFilters: () => void;
}) {
  // Brief status-pill confirmation when an inline stage change lands.
  const [flashId, setFlashId] = useState<number | null>(null);
  // Column currently being drag-resized (drives the handle's active styling).
  const [resizingId, setResizingId] = useState<string | null>(null);

  function handleMove(row: InvestorRow, status: string) {
    if (status === row.status) return;
    onMove(row, status);
    setFlashId(row.id);
    window.setTimeout(() => setFlashId((cur) => (cur === row.id ? null : cur)), 220);
  }

  const widthOf = (col: ColumnSpec) => prefs.sizing[col.id] ?? col.defaultWidth;

  function startResize(e: React.MouseEvent | React.TouchEvent, col: ColumnSpec) {
    e.preventDefault();
    e.stopPropagation();
    const startX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const startWidth = widthOf(col);
    setResizingId(col.id);
    const onPointerMove = (ev: MouseEvent | TouchEvent) => {
      const x = "touches" in ev ? ev.touches[0].clientX : ev.clientX;
      prefs.setWidth(col.id, Math.max(col.minWidth, startWidth + (x - startX)));
    };
    const onPointerUp = () => {
      setResizingId(null);
      window.removeEventListener("mousemove", onPointerMove);
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("touchmove", onPointerMove);
      window.removeEventListener("touchend", onPointerUp);
    };
    window.addEventListener("mousemove", onPointerMove);
    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("touchmove", onPointerMove);
    window.addEventListener("touchend", onPointerUp);
  }

  const dragCol = useRef<string | null>(null);

  const visibleColumns = useMemo(() => {
    const byId = new Map(COLUMNS.map((c) => [c.id, c]));
    return prefs.order
      .map((id) => byId.get(id))
      .filter((c): c is ColumnSpec => Boolean(c) && (c!.locked || !prefs.hidden.has(c!.id)));
  }, [prefs.order, prefs.hidden]);

  if (totalCount === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-16 text-center">
        <p className="text-sm font-medium">No investors yet</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Add your first target and let the agent research them — profile, signals, and talking
          points.
        </p>
        <Button size="sm" onClick={onAddInvestor} className="gap-1.5">
          <Plus className="size-3.5" /> Add investor
        </Button>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-16 text-center">
        <p className="text-sm font-medium">No matches</p>
        <p className="text-sm text-muted-foreground">
          None of your {totalCount} investors match the current filters.
        </p>
        {filtersActive && (
          <Button size="sm" variant="outline" onClick={onClearFilters} className="gap-1.5">
            <X className="size-3.5" /> Clear filters
          </Button>
        )}
      </div>
    );
  }

  const allVisibleSelected = rows.length > 0 && rows.every((r) => selection.has(r.id));
  const headerCtx: HeaderCtx = { sort, onSort, allVisibleSelected, onToggleSelectAll };
  const totalWidth = visibleColumns.reduce((sum, col) => sum + widthOf(col), 0);

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="text-sm" style={{ width: totalWidth, tableLayout: "fixed" }}>
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            {visibleColumns.map((col) => (
              <th
                key={col.id}
                aria-label={col.headerAriaLabel}
                draggable={!col.locked}
                onDragStart={col.locked ? undefined : () => (dragCol.current = col.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={
                  col.locked
                    ? undefined
                    : () => {
                        if (dragCol.current) prefs.reorder(dragCol.current, col.id);
                        dragCol.current = null;
                      }
                }
                style={{ width: widthOf(col) }}
                className={cn(
                  "group relative select-none font-medium",
                  col.thClassName ?? "px-2.5 py-2",
                  col.align === "right" && "text-right",
                )}
              >
                <span className={cn("flex items-center gap-1", col.align === "right" && "flex-row-reverse")}>
                  {!col.locked && (
                    <GripVertical className="size-3 shrink-0 cursor-grab opacity-0 transition-opacity group-hover:opacity-40" />
                  )}
                  {col.header(headerCtx)}
                </span>
                {!col.locked && (
                  <span
                    onMouseDown={(e) => startResize(e, col)}
                    onTouchStart={(e) => startResize(e, col)}
                    onClick={stop}
                    className={cn(
                      "absolute top-0 right-0 h-full w-1.5 cursor-col-resize touch-none select-none opacity-0 transition-opacity group-hover:opacity-100",
                      resizingId === col.id ? "bg-primary opacity-100" : "bg-border",
                    )}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const selected = selection.has(row.id);
            const signal = investorSignalState(row, now);
            const focused = focusedId === row.id;
            const cellCtx: CellCtx = {
              index: i,
              selected,
              signal,
              flashId,
              statusOptions,
              canEnrich,
              onToggleSelect,
              onToggleStar,
              onMove: handleMove,
              onEnrich,
              onOpen,
            };
            return (
              <tr
                key={row.id}
                data-row-id={row.id}
                tabIndex={focused ? 0 : -1}
                onClick={() => onOpen(row.id)}
                className={cn(
                  "group cursor-pointer border-b border-border/60 outline-none transition-colors last:border-0 motion-safe:transition-colors hover:bg-muted/40",
                  selected && "bg-primary/8",
                  focused && "bg-muted/40 ring-2 ring-inset ring-primary/40 motion-safe:duration-150",
                )}
              >
                {visibleColumns.map((col) => (
                  <td
                    key={col.id}
                    onClick={col.guard ? stop : undefined}
                    title={col.title?.(row)}
                    style={{ width: widthOf(col) }}
                    className={cn(
                      "px-2.5 py-1.5 align-middle",
                      col.align === "right" && "text-right",
                      col.tdClassName,
                    )}
                  >
                    {col.cell(row, cellCtx)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
