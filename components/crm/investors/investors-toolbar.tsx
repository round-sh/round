"use client";

import { Plus, Search, Sparkles, Star, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImportInvestorsButton } from "@/components/crm/investors/import-investors-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** Deterministic-signal facet, set by the Today rail's triage chips. */
export type SignalFacet = "all" | "stale" | "due" | "needsNext" | "pending";

export type InvestorFilters = {
  query: string;
  tiers: string[];
  type: string; // "all" or a specific investor type
  status: string; // "all" or a specific pipeline status
  fitMin: boolean;
  starred: boolean; // shortlist only
  signal: SignalFacet; // deterministic triage facet (Today rail)
};

export const EMPTY_INVESTOR_FILTERS: InvestorFilters = {
  query: "",
  tiers: [],
  type: "all",
  status: "all",
  fitMin: false,
  starred: false,
  signal: "all",
};

/**
 * Whether any filter is narrowing the list. One source of truth shared by the
 * toolbar's Clear chip, the table's empty state, and the client — no copies.
 */
export function investorFiltersActive(filters: InvestorFilters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.tiers.length > 0 ||
    filters.type !== "all" ||
    filters.status !== "all" ||
    filters.fitMin ||
    filters.starred ||
    filters.signal !== "all"
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
        active
          ? "border-primary bg-primary/10 text-primary"
          : "text-muted-foreground hover:border-foreground/30 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Search + filters over the target list, plus the primary entry points: Add,
 * and Enrich as a standing secondary CTA that activates once rows are checked.
 * Filters HIDE non-matching rows; the count keeps the full list size honest.
 */
export function InvestorsToolbar({
  filters,
  onChange,
  typeOptions,
  statusOptions,
  visibleCount,
  totalCount,
  selectedCount,
  canEnrich,
  onEnrich,
  onAdd,
  columnsMenu,
}: {
  filters: InvestorFilters;
  onChange: (next: InvestorFilters) => void;
  typeOptions: string[];
  statusOptions: string[];
  visibleCount: number;
  totalCount: number;
  selectedCount: number;
  canEnrich: boolean;
  onEnrich: () => void;
  onAdd: () => void;
  /** The shared "Columns" dropdown, supplied by the client (owns table prefs). */
  columnsMenu?: React.ReactNode;
}) {
  const active = investorFiltersActive(filters);

  function toggleTier(tier: string) {
    onChange({
      ...filters,
      tiers: filters.tiers.includes(tier)
        ? filters.tiers.filter((t) => t !== tier)
        : [...filters.tiers, tier],
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={filters.query}
          onChange={(e) => onChange({ ...filters, query: e.target.value })}
          placeholder="Find an investor…"
          className="h-7 w-52 pl-8 text-xs"
          aria-label="Search investors by name, contact, or notes"
        />
      </div>
      <Chip
        active={filters.starred}
        onClick={() => onChange({ ...filters, starred: !filters.starred })}
      >
        <Star className={filters.starred ? "size-3 fill-current" : "size-3"} /> Shortlist
      </Chip>
      {(["A", "B", "C"] as const).map((tier) => (
        <Chip key={tier} active={filters.tiers.includes(tier)} onClick={() => toggleTier(tier)}>
          Tier {tier}
        </Chip>
      ))}
      <Select value={filters.type} onValueChange={(type) => onChange({ ...filters, type })}>
        <SelectTrigger
          size="sm"
          className={cn(
            "h-7 rounded-full px-2.5 text-xs",
            filters.type !== "all" && "border-primary bg-primary/10 text-primary",
          )}
          aria-label="Filter by type"
        >
          <SelectValue placeholder="Type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All types</SelectItem>
          {typeOptions.map((t) => (
            <SelectItem key={t} value={t}>
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filters.status} onValueChange={(status) => onChange({ ...filters, status })}>
        <SelectTrigger
          size="sm"
          className={cn(
            "h-7 rounded-full px-2.5 text-xs",
            filters.status !== "all" && "border-primary bg-primary/10 text-primary",
          )}
          aria-label="Filter by status"
        >
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          {statusOptions.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Chip active={filters.fitMin} onClick={() => onChange({ ...filters, fitMin: !filters.fitMin })}>
        Fit ≥ 7
      </Chip>
      {active && (
        <Chip active={false} onClick={() => onChange(EMPTY_INVESTOR_FILTERS)}>
          <X className="size-3" /> Clear
        </Chip>
      )}
      <span className="ml-1 text-xs tabular-nums text-muted-foreground">
        {active ? `${visibleCount} of ${totalCount}` : `${totalCount} investors`}
      </span>
      <span className="hidden text-xs text-muted-foreground/60 lg:inline">
        · j/k to move · e to enrich · / to search
      </span>
      <div className="ml-auto flex items-center gap-1.5">
        {columnsMenu}
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1.5"
          disabled={!canEnrich || selectedCount === 0}
          title={
            !canEnrich
              ? "Set EXA_API_KEY to enable enrichment"
              : selectedCount === 0
                ? "Check investors in the list to enrich them"
                : undefined
          }
          onClick={onEnrich}
        >
          <Sparkles className="size-3.5" />
          {selectedCount > 0 ? `Enrich ${selectedCount}` : "Enrich"}
        </Button>
        <ImportInvestorsButton />
        <Button size="sm" className="h-7 gap-1.5" onClick={onAdd}>
          <Plus className="size-3.5" /> Add investor
        </Button>
      </div>
    </div>
  );
}
