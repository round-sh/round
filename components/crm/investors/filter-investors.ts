import { investorSignalState } from "@/lib/crm/signals";
import { STATUSES } from "@/lib/crm/stages";

import type { InvestorRow, SortState } from "./investors-table";
import type { InvestorFilters } from "./investors-toolbar";

/**
 * Pure filter + sort + facet derivation for the investors list, lifted out of
 * the client shell so it can be unit-tested in isolation. Rows arrive whole; the
 * client owns the optimistic patch + filter state and hands them in. Nothing
 * here touches React — same input, same output, every time.
 */

const STATUS_ORDER = new Map<string, number>(STATUSES.map((s, i) => [s, i]));

/** Stable comparator for two rows under the active sort. Ties break by name. */
export function compareRows(a: InvestorRow, b: InvestorRow, sort: SortState): number {
  const dir = sort.dir === "asc" ? 1 : -1;
  switch (sort.key) {
    case "rank": {
      if (a.rank == null && b.rank == null) return a.name.localeCompare(b.name);
      if (a.rank == null) return 1;
      if (b.rank == null) return -1;
      return (a.rank - b.rank) * dir;
    }
    case "tier": {
      if (!a.tier && !b.tier) return a.name.localeCompare(b.name);
      if (!a.tier) return 1;
      if (!b.tier) return -1;
      return a.tier.localeCompare(b.tier) * dir;
    }
    case "name":
      return a.name.localeCompare(b.name) * dir;
    case "type": {
      if (!a.type && !b.type) return a.name.localeCompare(b.name);
      if (!a.type) return 1;
      if (!b.type) return -1;
      return a.type.localeCompare(b.type) * dir;
    }
    case "fit": {
      if (a.fit == null && b.fit == null) return a.name.localeCompare(b.name);
      if (a.fit == null) return 1;
      if (b.fit == null) return -1;
      return (a.fit - b.fit) * dir;
    }
    case "status": {
      const ai = STATUS_ORDER.get(a.status) ?? STATUSES.length;
      const bi = STATUS_ORDER.get(b.status) ?? STATUSES.length;
      if (ai === bi) return a.name.localeCompare(b.name);
      return (ai - bi) * dir;
    }
  }
}

/** The distinct investor types present in the data, alphabetised. */
export function deriveTypeOptions(rows: InvestorRow[]): string[] {
  return [...new Set(rows.map((r) => r.type).filter((t): t is string => !!t))].sort();
}

/**
 * Statuses present in the data, canonical ones first (in pipeline order), then
 * any custom statuses alphabetised — the toolbar's status filter vocabulary.
 */
export function deriveStatusOptions(rows: InvestorRow[]): string[] {
  const present = new Set(rows.map((r) => r.status));
  const ordered = STATUSES.filter((s) => present.has(s));
  const custom = [...present].filter((s) => !STATUS_ORDER.has(s)).sort();
  return [...ordered, ...custom];
}

/**
 * The full status vocabulary the inline Select can move a row to: every
 * canonical status, plus any custom status already in the data.
 */
export function deriveStatusVocab(rows: InvestorRow[]): string[] {
  const custom = [...new Set(rows.map((r) => r.status))].filter((s) => !STATUS_ORDER.has(s));
  return [...STATUSES, ...custom];
}

/**
 * Filter the rows by the active filters, then sort by the active sort. `now` is
 * the shared anchor for deterministic signal facets so every row agrees on
 * "today".
 */
export function filterAndSortInvestors(
  rows: InvestorRow[],
  filters: InvestorFilters,
  sort: SortState,
  now: Date,
): InvestorRow[] {
  const q = filters.query.trim().toLowerCase();
  const matched = rows.filter((r) => {
    if (q) {
      const hay = [r.name, r.contact, r.notes, r.about, r.whyFit]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.starred && !r.starred) return false;
    if (filters.tiers.length > 0 && !filters.tiers.includes(r.tier ?? "")) return false;
    if (filters.type !== "all" && r.type !== filters.type) return false;
    if (filters.status !== "all" && r.status !== filters.status) return false;
    if (filters.fitMin && (r.fit ?? 0) < 7) return false;
    if (filters.signal !== "all") {
      const s = investorSignalState(r, now);
      if (filters.signal === "stale" && s.ageDot !== "stale") return false;
      if (filters.signal === "due" && s.dueState === "none") return false;
      if (filters.signal === "needsNext" && !s.needsNextAction) return false;
      if (filters.signal === "pending" && !r.hasPendingProposal) return false;
    }
    return true;
  });
  return matched.sort((a, b) => compareRows(a, b, sort));
}
