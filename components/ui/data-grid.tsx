"use client";

import * as React from "react";
import {
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown, ChevronUp, GripVertical, MoreHorizontal, Plus, X } from "lucide-react";

import { ColumnSettingsMenu } from "@/components/ui/column-settings-menu";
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
import { multiple, number as fmtNumber, pct, shares as fmtShares, usd, usdCompact } from "@/lib/format";
import { useTablePrefs } from "@/lib/table/use-table-prefs";
import { cn } from "@/lib/utils";

export type GridCellKind = "text" | "number" | "money" | "moneyCompact" | "percent" | "shares" | "multiple";

export interface GridColumn<T> {
  id: string;
  header: string;
  width?: number; // initial px
  minWidth?: number;
  align?: "left" | "right";
  sortable?: boolean; // default true
  kind?: GridCellKind; // formatting + numeric editor
  get: (row: T) => string | number | null | undefined;
  cell?: (row: T) => React.ReactNode; // custom read render
  set?: (row: T, value: string | number) => T; // editable if present
  commit?: (row: T, value: string | number) => void; // editable; applies the edit itself (for edits that touch state beyond this row)
  options?: { value: string; label: string }[]; // select editor
  readOnly?: (row: T) => boolean;
  hideable?: boolean; // default true — set false to keep a column always visible
  locked?: boolean; // always visible + non-reorderable
}

export interface DataGridProps<T> {
  gridId: string; // persistence key for column sizing + order
  columns: GridColumn<T>[];
  rows: T[];
  onChange?: (rows: T[]) => void;
  newRow?: () => T;
  addLabel?: string;
  stickyFirst?: boolean;
  empty?: string;
  initialSort?: { id: string; desc: boolean }[];
  rowClassName?: (row: T) => string | undefined;
  showColumnMenu?: boolean; // default true — the "Columns" show/hide dropdown
}

function format(kind: GridCellKind | undefined, raw: string | number | null | undefined): string {
  if (raw == null || raw === "") return "—";
  if (typeof raw === "string") return raw;
  switch (kind) {
    case "money":
      return usd(raw);
    case "moneyCompact":
      return usdCompact(raw);
    case "percent":
      return pct(raw);
    case "shares":
      return fmtShares(raw);
    case "multiple":
      return multiple(raw);
    case "number":
      return fmtNumber(raw);
    default:
      return String(raw);
  }
}

const isNumericKind = (k?: GridCellKind) => Boolean(k) && k !== "text";

// ---- editing cell --------------------------------------------------------
function SelectEditor<T>({ column, row, onCommit, onCancel }: { column: GridColumn<T>; row: T; onCommit: (v: string) => void; onCancel: () => void }) {
  const raw = column.get(row);
  return (
    <Select defaultValue={String(raw ?? "")} open onValueChange={(v) => onCommit(v)} onOpenChange={(o) => !o && onCancel()}>
      <SelectTrigger size="sm" className="h-7 w-full border-0 bg-transparent shadow-none focus-visible:ring-1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {column.options!.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function InputEditor<T>({ column, row, onCommit, onCancel }: { column: GridColumn<T>; row: T; onCommit: (v: string | number) => void; onCancel: () => void }) {
  const raw = column.get(row);
  const numeric = isNumericKind(column.kind);
  const seed = numeric
    ? raw == null
      ? ""
      : column.kind === "percent"
        ? String(Number((Number(raw) * 100).toFixed(4)))
        : String(raw)
    : String(raw ?? "");
  const [draft, setDraft] = React.useState(seed);
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = () => {
    if (!numeric) return onCommit(draft);
    const cleaned = draft.replace(/[$,%\s]/g, "");
    if (cleaned === "") return onCommit(0);
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return onCancel();
    onCommit(column.kind === "percent" ? n / 100 : n);
  };

  return (
    <input
      ref={ref}
      value={draft}
      inputMode={numeric ? "decimal" : "text"}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        else if (e.key === "Escape") onCancel();
      }}
      onBlur={commit}
      className={cn(
        "w-full rounded-sm bg-background px-2.5 py-1 text-sm outline-none ring-1 ring-ring",
        numeric && "text-right tabular-nums",
      )}
    />
  );
}

export function DataGrid<T>({
  gridId,
  columns,
  rows,
  onChange,
  newRow,
  addLabel = "Add row",
  stickyFirst = false,
  empty = "Nothing here yet.",
  initialSort,
  rowClassName,
  showColumnMenu = true,
}: DataGridProps<T>) {
  const columnIds = React.useMemo(() => columns.map((c) => c.id), [columns]);
  const lockedIds = React.useMemo(
    () => columns.filter((c) => c.locked || c.hideable === false).map((c) => c.id),
    [columns],
  );
  const prefs = useTablePrefs({ tableId: gridId, columnIds, lockedIds });
  const [sorting, setSorting] = React.useState<SortingState>(initialSort ?? []);
  const [editing, setEditing] = React.useState<{ r: number; c: string } | null>(null);
  const dragCol = React.useRef<string | null>(null);

  // Hidden ids → TanStack's `{ id: false }` visibility map (driven by the menu).
  const columnVisibility = React.useMemo<VisibilityState>(
    () => Object.fromEntries([...prefs.hidden].map((id) => [id, false])),
    [prefs.hidden],
  );

  const columnDefs = React.useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((c) => ({
        id: c.id,
        accessorFn: (row) => c.get(row) ?? "",
        header: c.header,
        enableSorting: c.sortable ?? true,
        size: c.width ?? 160,
        minSize: c.minWidth ?? 64,
        meta: { gc: c },
      })),
    [columns],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns: columnDefs,
    state: { sorting, columnSizing: prefs.sizing, columnOrder: prefs.order, columnVisibility },
    onSortingChange: setSorting,
    onColumnSizingChange: prefs.setSizing,
    onColumnOrderChange: prefs.setOrder,
    onColumnVisibilityChange: (updater) => {
      const next = typeof updater === "function" ? updater(columnVisibility) : updater;
      prefs.setHidden(Object.entries(next).filter(([, v]) => v === false).map(([id]) => id));
    },
    columnResizeMode: "onChange",
    enableColumnResizing: true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const updateRow = (i: number, row: T) => onChange?.(rows.map((r, idx) => (idx === i ? row : r)));
  const removeRow = (i: number) => onChange?.(rows.filter((_, idx) => idx !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= rows.length || !onChange) return;
    const next = rows.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const totalWidth = table.getTotalSize() + (onChange ? 44 : 0);

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      {showColumnMenu ? (
        <div className="flex justify-end border-b px-2 py-1.5">
          <ColumnSettingsMenu
            columns={columns.map((c) => ({ id: c.id, label: c.header, locked: c.locked || c.hideable === false }))}
            hidden={prefs.hidden}
            onToggle={prefs.toggleVisibility}
            onReset={prefs.reset}
          />
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="text-sm" style={{ width: totalWidth, tableLayout: "fixed" }}>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b">
                {hg.headers.map((header, i) => {
                  const gc = (header.column.columnDef.meta as { gc: GridColumn<T> }).gc;
                  const sorted = header.column.getIsSorted();
                  const canSort = header.column.getCanSort();
                  const sticky = stickyFirst && i === 0;
                  return (
                    <th
                      key={header.id}
                      draggable
                      onDragStart={() => (dragCol.current = gc.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => dragCol.current && prefs.reorder(dragCol.current, gc.id)}
                      style={{ width: header.getSize() }}
                      className={cn(
                        "group relative select-none px-3 py-2.5 text-left text-xs font-medium text-muted-foreground",
                        gc.align === "right" && "text-right",
                        sticky && "sticky left-0 z-10 bg-card",
                      )}
                    >
                      <span className={cn("flex items-center gap-1", gc.align === "right" && "flex-row-reverse")}>
                        <GripVertical className="size-3 cursor-grab opacity-0 transition-opacity group-hover:opacity-40" />
                        <button
                          type="button"
                          disabled={!canSort}
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn("flex min-w-0 items-center gap-1 truncate", canSort && "hover:text-foreground")}
                        >
                          <span className="truncate">{gc.header}</span>
                          {canSort ? (
                            sorted === "asc" ? <ArrowUp className="size-3 shrink-0" /> : sorted === "desc" ? <ArrowDown className="size-3 shrink-0" /> : <ChevronsUpDown className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-40" />
                          ) : null}
                        </button>
                      </span>
                      <span
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        className={cn(
                          "absolute top-0 right-0 h-full w-1.5 cursor-col-resize touch-none select-none opacity-0 transition-opacity group-hover:opacity-100",
                          header.column.getIsResizing() ? "bg-primary opacity-100" : "bg-border",
                        )}
                      />
                    </th>
                  );
                })}
                {onChange ? <th className="w-11" /> : null}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (onChange ? 1 : 0)} className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {empty}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className={cn("group border-b border-border/60 transition-colors duration-150 ease-out last:border-0 hover:bg-muted/30", rowClassName?.(row.original))}>
                  {row.getVisibleCells().map((cell, i) => {
                    const gc = (cell.column.columnDef.meta as { gc: GridColumn<T> }).gc;
                    const r = row.index;
                    const data = row.original;
                    const editable = Boolean(gc.set || gc.commit) && !(gc.readOnly?.(data) ?? false);
                    const isEditing = editing?.r === r && editing.c === gc.id;
                    const sticky = stickyFirst && i === 0;
                    return (
                      <td
                        key={cell.id}
                        style={{ width: cell.column.getSize() }}
                        onDoubleClick={() => editable && setEditing({ r, c: gc.id })}
                        className={cn(
                          "truncate px-3 py-2 align-middle",
                          gc.align === "right" && "text-right tabular-nums",
                          editable && !isEditing && "cursor-text",
                          sticky && "sticky left-0 z-10 bg-card group-hover:bg-muted/30",
                        )}
                        title={!isEditing && typeof gc.get(data) === "string" ? String(gc.get(data)) : undefined}
                      >
                        {isEditing ? (
                          gc.options ? (
                            <SelectEditor
                              column={gc}
                              row={data}
                              onCommit={(v) => {
                                if (gc.commit) gc.commit(data, v);
                                else if (gc.set) updateRow(r, gc.set(data, v));
                                setEditing(null);
                              }}
                              onCancel={() => setEditing(null)}
                            />
                          ) : (
                            <InputEditor
                              column={gc}
                              row={data}
                              onCommit={(v) => {
                                if (gc.commit) gc.commit(data, v);
                                else if (gc.set) updateRow(r, gc.set(data, v));
                                setEditing(null);
                              }}
                              onCancel={() => setEditing(null)}
                            />
                          )
                        ) : gc.cell ? (
                          gc.cell(data)
                        ) : (
                          <span className={cn(editable ? "text-foreground" : "text-muted-foreground")}>{format(gc.kind, gc.get(data))}</span>
                        )}
                      </td>
                    );
                  })}
                  {onChange ? (
                    <td className="w-11 px-1 text-right align-middle">
                      <DropdownMenu>
                        <DropdownMenuTrigger aria-label="Row actions" className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
                          <MoreHorizontal className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-36">
                          <DropdownMenuItem disabled={row.index === 0} onClick={() => move(row.index, -1)}>
                            <ChevronUp className="size-3.5" /> Move up
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={row.index === rows.length - 1} onClick={() => move(row.index, 1)}>
                            <ChevronDown className="size-3.5" /> Move down
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => removeRow(row.index)}>
                            <X className="size-3.5" /> Remove
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {newRow && onChange ? (
        <button
          type="button"
          onClick={() => onChange([...rows, newRow()])}
          className="flex w-full items-center gap-1.5 border-t px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
        >
          <Plus className="size-3.5" />
          {addLabel}
        </button>
      ) : null}
    </div>
  );
}
