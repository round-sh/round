/**
 * Pure read-side selectors over a computed RoundModel. These hold the small
 * "derive X from the model" rules that pages kept re-deriving inline (find a
 * holder by kind, the final stage index, the team-floor verdict) so the logic
 * lives in one place and can't drift between surfaces.
 *
 * No engine math lives here — these only read already-computed model fields
 * (plus a few input-side raise selectors the engine and setup share).
 */
import { DEFAULT_BURDEN_PCT, TEAM_CATEGORY } from "./constants";
import type { HolderKind, Investment, Round, RoundModel, SpendItem } from "./types";

/**
 * Salary-base monthly of a spend line — headcount at `heads × salary ÷ 12`
 * before the burden uplift, opex at its monthly amount. The Team grid shows
 * this next to the fully-loaded figure so the uplift is legible per row.
 */
export function spendMonthlyBase(row: SpendItem): number {
  return row.kind === "headcount"
    ? ((row.count ?? 0) * (row.salaryEach ?? 0)) / 12
    : row.monthlyAmount ?? 0;
}

/**
 * Fully-loaded monthly cost of a single spend line — headcount bills
 * `heads × salary ÷ 12 × (1 + burden)` (burden covers employer taxes,
 * benefits, payroll overhead), opex bills its monthly amount. Pages derive
 * line subtotals and `% of burn` from this, so it lives here rather than
 * being re-copied per surface.
 *
 * A row with no burden set bills at the standard default — salaries are never
 * actually base-only — while an explicit 0 means deliberately unburdened
 * (contractors, already-loaded figures).
 *
 * Mirrors the engine's internal `monthlyOf`; the engine keeps its own private
 * copy to stay self-contained, but read surfaces should share this one.
 */
export function spendMonthly(row: SpendItem): number {
  return row.kind === "headcount"
    ? spendMonthlyBase(row) * (1 + (row.burdenPct ?? DEFAULT_BURDEN_PCT))
    : row.monthlyAmount ?? 0;
}

/** Whether a spend row belongs to the Team section. Membership is the category,
 * not `kind` — `kind` is the derived billing shape (see spendWithCategory). */
export function isTeamSpend(row: SpendItem): boolean {
  return row.category === TEAM_CATEGORY;
}

/**
 * Re-categorize a spend row, keeping `kind` derived from the category: Team
 * rows bill as headcount (heads × salary ÷ 12, plus burden), everything else
 * as flat opex. Crossing that line converts the row's shape while preserving
 * its loaded monthly cost — a lump line entering Team becomes 1 head at the
 * equivalent annual salary (no burden); a headcount line leaving Team
 * collapses to its loaded flat monthly. Passing
 * the row's current category normalizes legacy rows whose kind had drifted.
 */
export function spendWithCategory(row: SpendItem, category: string): SpendItem {
  const kind = category === TEAM_CATEGORY ? "headcount" : "opex";
  if (row.kind === kind) return { ...row, category };
  const monthly = spendMonthly(row);
  // Explicit 0 burden on conversion into Team: the lump figure was already
  // fully loaded, and a null here would re-apply the default uplift on top.
  return kind === "headcount"
    ? { ...row, category, kind, count: 1, salaryEach: monthly * 12, burdenPct: 0, monthlyAmount: null }
    : { ...row, category, kind, monthlyAmount: monthly, count: null, salaryEach: null, burdenPct: null };
}

/** Index of the final stage (today + each priced round), clamped to >= 0. */
export function finalStageIndex(model: RoundModel): number {
  return Math.max(0, model.stages.length - 1);
}

/** Label of the final stage, or an em-dash if there are none. */
export function finalStageLabel(model: RoundModel): string {
  return model.stages[finalStageIndex(model)]?.label ?? "—";
}

/** First holder of a given kind (e.g. the ESOP or pool holder), if any. */
export function holderByKind(model: RoundModel, kind: HolderKind) {
  return model.holders.find((h) => h.kind === kind);
}

/**
 * A team-ownership floor under-shoot smaller than this renders as "0%", so we
 * treat it as "at the floor" rather than a scary near-zero "under by 0%".
 */
const FLOOR_EPSILON = 0.005;

export interface FloorVerdict {
  /** Team ownership at the final stage. */
  teamPct: number;
  /** The floor being judged against. */
  floor: number;
  /** Clears the floor outright. */
  meets: boolean;
  /** Below the floor but within rounding distance of it. */
  near: boolean;
  /** How far below the floor (>= 0; 0 when meeting it). */
  gap: number;
}

/** Judge final team ownership against a floor — the shared pass/fail verdict. */
export function teamFloorVerdict(model: RoundModel, floor: number): FloorVerdict {
  const teamPct = model.founder.teamPctFinal;
  const meets = teamPct >= floor;
  const gap = Math.max(0, floor - teamPct);
  const near = !meets && gap < FLOOR_EPSILON;
  return { teamPct, floor, meets, near, gap };
}

/**
 * A planned-vs-target gap inside this fraction of the target reads as "at
 * target" — sub-half-percent deltas are rounding noise, not a real shortfall.
 */
const FILL_EPSILON = 0.005;

export type FillStatus = "no-target" | "below" | "at" | "above";

export interface FillSummary {
  /** The round's target raise ($). */
  target: number;
  /** Sum of every check, any status — the breakdown that fills the cap table. */
  planned: number;
  /** Committed + paid checks. */
  secured: number;
  /** Paid checks only. */
  paid: number;
  /** planned − target (negative = under target). */
  delta: number;
  /** planned ÷ target; 0 when no target. */
  fillPct: number;
  status: FillStatus;
}

/** Committed + paid money among one round's checks (planned checks excluded). */
export function securedFor(investments: Investment[], roundId: number): number {
  return investments
    .filter((inv) => inv.roundId === roundId && (inv.status ?? "planned") !== "planned")
    .reduce((s, inv) => s + inv.amount, 0);
}

/**
 * The round currently being raised: the first round (by sortOrder) whose target
 * isn't covered by secured money. Null when every round's target is filled.
 * Setup's focus state and the engine's budget-follows-raise source both read
 * this, so "the live raise" can't drift between surfaces.
 */
export function raisingRoundId(rounds: Round[], investments: Investment[]): number | null {
  const ordered = rounds.slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  for (const r of ordered) {
    const target = r.targetAmount ?? 0;
    if (!(target > 0 && securedFor(investments, r.id) >= target)) return r.id;
  }
  return null;
}

/**
 * Judge a round's investment breakdown against its target raise — the shared
 * below/at/above verdict the setup card, summary, and header all read from.
 */
export function roundFillSummary(args: {
  target: number;
  planned: number;
  secured: number;
  paid: number;
}): FillSummary {
  const { target, planned, secured, paid } = args;
  const delta = planned - target;
  const fillPct = target > 0 ? planned / target : 0;
  let status: FillStatus;
  if (target <= 0) status = "no-target";
  else if (delta < -target * FILL_EPSILON) status = "below";
  else if (delta > target * FILL_EPSILON) status = "above";
  else status = "at";
  return { target, planned, secured, paid, delta, fillPct, status };
}

/**
 * Smallest "nice" number (1 / 2.5 / 5 × 10^n) ≥ value, floored at $1M — used
 * as a stable slider ceiling so the rail lands on round figures.
 */
export function niceCeil(value: number): number {
  const FLOOR = 1_000_000;
  if (!(value > FLOOR)) return FLOOR;
  const mag = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2.5, 5, 10]) {
    if (m * mag >= value) return m * mag;
  }
  return 10 * mag;
}
