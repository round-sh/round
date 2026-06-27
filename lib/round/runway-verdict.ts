/**
 * The honest runway verdict — one source of truth for "when does cash run out,
 * does the budget clear a year, and what are the two levers to fix it". The
 * use-of-funds header strip, the Verdict band, and any agent impact line all
 * read this so the gap math can't drift between surfaces (it used to be
 * recomputed inline in the rail's JSX).
 *
 * Pure: it only reads already-computed `model.useOfFunds` fields. No engine math.
 */
import type { RoundModel } from "./types";

export type VerdictTone = "covered" | "short" | "none";

export interface RunwayVerdict {
  /** Runway in months (0 when burn/budget aren't set). */
  months: number;
  /** Runway expressed as a calendar month (e.g. "Mar 2028"), or null if unbounded. */
  zeroCashDate: string | null;
  /** Whether the budget covers at least a 12-month plan. */
  coversYear: boolean;
  /**
   * Signed dollars vs a 12-month plan: positive = cushion over a year,
   * negative = short of it. 0 when there's no burn to judge.
   */
  gap: number;
  /** Extra cash needed to clear a 12-month plan (>= 0; 0 when covered). */
  raiseToClear: number;
  /** Burn cut per month that would clear a 12-month plan (>= 0; 0 when covered). */
  cutPerMoToClear: number;
  /** Under 12 mo → "short"; covered → "covered"; no burn set → "none". */
  tone: VerdictTone;
}

/** Runway as a "Mon YYYY" calendar label, anchored to today. Null if unbounded. */
function zeroCashLabel(months: number): string | null {
  if (!(months > 0) || !Number.isFinite(months)) return null;
  const d = new Date();
  d.setMonth(d.getMonth() + Math.round(months));
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

/**
 * Build the verdict from a computed model's use-of-funds slice. The two levers
 * derive from the same `plan12moCost` vs `budget` gap: raise the gap, or trim
 * it spread across the 12 months (so `cutPerMoToClear ≈ gap / 12`, the steady
 * monthly burn reduction that brings the plan under budget).
 */
export function runwayVerdict(uof: RoundModel["useOfFunds"]): RunwayVerdict {
  const { budget, monthlyBurn, runwayMonths, plan12moCost } = uof;

  if (!(monthlyBurn > 0)) {
    return {
      months: 0,
      zeroCashDate: null,
      coversYear: false,
      gap: 0,
      raiseToClear: 0,
      cutPerMoToClear: 0,
      tone: "none",
    };
  }

  const gap = budget - plan12moCost; // + cushion / − short
  const coversYear = gap >= 0;
  const shortfall = Math.max(0, -gap);

  return {
    months: runwayMonths,
    zeroCashDate: zeroCashLabel(runwayMonths),
    coversYear,
    gap,
    raiseToClear: shortfall,
    // Spread the shortfall over the 12-month window — the steady monthly trim
    // that pulls the plan under budget.
    cutPerMoToClear: shortfall / 12,
    tone: coversYear ? "covered" : "short",
  };
}
