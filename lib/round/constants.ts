import type { Instrument, InvestmentStatus } from "./types";

/** Default team-ownership floor a founder wants to stay above at the final stage.
 * Shared so the "stay above" threshold can't silently diverge between surfaces. */
export const DEFAULT_TEAM_FLOOR = 0.5;

/** Fixed spend/grant category set — shared so the option lists and colors never drift. */
export const SPEND_CATEGORIES = ["Headcount", "Compute", "Tools", "Legal", "Marketing", "Other"] as const;

/** The category that defines the Team section — spend kind is derived from it. */
export const TEAM_CATEGORY: (typeof SPEND_CATEGORIES)[number] = "Headcount";

/** Default fully-burdened uplift on salary (employer taxes, benefits, payroll
 * overhead) seeded onto new hires. Per-row editable; rows without a value bill
 * at salary base. */
export const DEFAULT_BURDEN_PCT = 0.2;

export const CATEGORY_OPTIONS = SPEND_CATEGORIES.map((c) => ({ value: c, label: c }));

const CATEGORY_COLOR: Record<string, string> = {
  Headcount: "#4d5320",
  Compute: "#67762d",
  Tools: "#84953a",
  Legal: "#a3b049",
  Marketing: "#9de574",
  Other: "#c9c7bc",
};

export function categoryColor(category: string): string {
  return CATEGORY_COLOR[category] ?? "#c9c7bc";
}

export const SPEND_KIND_OPTIONS = [
  { value: "opex", label: "Opex" },
  { value: "headcount", label: "Headcount" },
];

/** Instrument dropdown options + long labels — one source so the cell and detail stay in sync. */
export const INSTRUMENT_OPTIONS: { value: Instrument; label: string }[] = [
  { value: "safe_post", label: "SAFE (post)" },
  { value: "safe_pre", label: "SAFE (pre)" },
  { value: "equity", label: "Equity" },
];

export const INSTRUMENT_LABEL: Record<Instrument, string> = {
  safe_post: "SAFE (post-money)",
  safe_pre: "SAFE (pre-money)",
  equity: "Priced equity",
};

/** Check status pill palette + sort weight — mirrors setup's dots so a check
 * reads the same on every surface (overview, setup, returns). Lives here (not in
 * a client component) so server components can import the value, not a client ref. */
export const CHECK_STATUS: Record<
  InvestmentStatus,
  { label: string; weight: number; className: string }
> = {
  paid: { label: "Paid", weight: 0, className: "text-emerald-600 dark:text-emerald-500" },
  committed: { label: "Committed", weight: 1, className: "text-amber-600 dark:text-amber-500" },
  planned: { label: "Planned", weight: 2, className: "text-muted-foreground/70" },
};
