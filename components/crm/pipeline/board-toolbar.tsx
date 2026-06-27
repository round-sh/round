"use client";

import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PipelineFilters = {
  query: string;
  tiers: string[];
  fitMin: boolean;
  attention: boolean;
};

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
 * Search + quick filters over both views. Filters HIDE non-matching cards;
 * lanes show "x of y" so the funnel shape stays honest while narrowed.
 */
export function BoardToolbar({
  filters,
  onChange,
}: {
  filters: PipelineFilters;
  onChange: (next: PipelineFilters) => void;
}) {
  const active =
    filters.query.trim() !== "" || filters.tiers.length > 0 || filters.fitMin || filters.attention;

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
          aria-label="Search investors by name or contact"
        />
      </div>
      {(["A", "B", "C"] as const).map((tier) => (
        <Chip key={tier} active={filters.tiers.includes(tier)} onClick={() => toggleTier(tier)}>
          Tier {tier}
        </Chip>
      ))}
      <Chip active={filters.fitMin} onClick={() => onChange({ ...filters, fitMin: !filters.fitMin })}>
        Fit ≥ 7
      </Chip>
      <Chip
        active={filters.attention}
        onClick={() => onChange({ ...filters, attention: !filters.attention })}
      >
        Needs attention
      </Chip>
      {active && (
        <Chip
          active={false}
          onClick={() => onChange({ query: "", tiers: [], fitMin: false, attention: false })}
        >
          <X className="size-3" /> Clear
        </Chip>
      )}
    </div>
  );
}
