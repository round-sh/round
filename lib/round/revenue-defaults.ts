/**
 * Seed defaults for the revenue model, in a dependency-free leaf module so both
 * `serialize` (which backfills legacy scenarios) and `revenue-projection` (which
 * re-exports these) can import them without a cycle. Values are research-anchored
 * and always labeled "seeded" in the UI — a credible starting canvas to edit away
 * from, never presented as data.
 */

import type { DriverRange, RevenueConfig, RevenueTier } from "./types";

const range = (low: number, base: number, high: number): DriverRange => ({ low, base, high });

/**
 * A single blended motion — the founder grows into multiple tiers.
 * `newAccountsPerMonth` is **new paying customers / month** (conversion defaults
 * to 1, so the headline driver reads as customers, not funnel). Acquisition is a
 * FLAT rate by default (`monthlyGrowthPct` 0) — compounding a MoM-growth *range*
 * over 3 years explodes the bands into uselessness, so ramp is opt-in/advanced.
 */
export function defaultTier(id: number, name = "All customers"): RevenueTier {
  return {
    id,
    name,
    newAccountsPerMonth: range(1, 2, 4), // new paying customers / month
    conversionPct: range(1, 1, 1), // funnel handled in advanced; headline = paying
    monthlyGrowthPct: range(0, 0, 0), // flat acquisition by default (ramp is advanced)
    annualNrrPct: range(1.0, 1.1, 1.25),
    monthlyLogoChurnPct: range(0.005, 0.01, 0.02),
    acv: 24_000, // $2k / mo per customer
    grossMarginPct: 0.7,
    sortOrder: id,
  };
}

export const DEFAULT_REVENUE: RevenueConfig = {
  pricingMode: "seat",
  horizonMonths: 36,
  startMonth: 1,
  anchor: { currentArr: 0, currentCustomers: 0 },
  tiers: [defaultTier(1)],
  milestones: [1_000_000, 2_000_000, 5_000_000],
  goalStage: "series_a",
  target: 1_000_000,
  goalHorizonMonths: 18,
  actuals: [],
  useActualsAnchor: true,
  edited: [],
};

/** Backfill optional fields + tier ids on a (possibly legacy) revenue config. */
export function withRevenueDefaults(revenue: RevenueConfig | undefined): RevenueConfig {
  if (!revenue) return structuredClone(DEFAULT_REVENUE);
  let maxId = revenue.tiers.reduce((m, t) => Math.max(m, t.id ?? 0), 0);
  return {
    pricingMode: revenue.pricingMode ?? DEFAULT_REVENUE.pricingMode,
    horizonMonths: revenue.horizonMonths ?? DEFAULT_REVENUE.horizonMonths,
    startMonth: revenue.startMonth ?? DEFAULT_REVENUE.startMonth,
    // Current ARR starts now (month 1) unless there's a services phase to wait on
    // — auto-heals orphaned `recurringStartMonth` values that would drop the
    // trajectory to $0 before the recurring book "starts".
    anchor: (() => {
      const a = revenue.anchor ?? { ...DEFAULT_REVENUE.anchor };
      const hasServices = (revenue.services?.backlog ?? 0) > 0;
      return { ...a, recurringStartMonth: hasServices ? a.recurringStartMonth ?? 1 : 1 };
    })(),
    services: revenue.services,
    milestones: revenue.milestones?.length ? revenue.milestones : [...DEFAULT_REVENUE.milestones],
    goalStage: revenue.goalStage ?? DEFAULT_REVENUE.goalStage,
    target: revenue.target ?? DEFAULT_REVENUE.target,
    goalHorizonMonths: revenue.goalHorizonMonths ?? DEFAULT_REVENUE.goalHorizonMonths,
    actuals: revenue.actuals ?? [],
    useActualsAnchor: revenue.useActualsAnchor ?? true,
    edited: revenue.edited ?? [],
    tiers: (revenue.tiers?.length ? revenue.tiers : DEFAULT_REVENUE.tiers).map((t) =>
      t.id != null ? t : { ...t, id: ++maxId },
    ),
  };
}
