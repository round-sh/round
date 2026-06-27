/**
 * Forward revenue projection for the Growth section. Pure functions: turn a
 * founder's unit economics into projected ARR over time, fan it into three
 * honest confidence bands, find when each crosses a milestone, and map the ARR
 * to an implied valuation using the SAME benchmark engine the Round studio uses
 * (so forward and inverse never disagree).
 *
 * Kept out of `runModel` on purpose — this is a memoized selector like
 * `lib/round/revenue.ts`, so the golden cap-table engine and its alternate-
 * scenario cache aren't taxed by a revenue recompute. ~horizon × 3 bands ×
 * tiers iterations — trivial.
 *
 * Bands are *derived*, not stored: every driver carries a low/base/high range,
 * and the band walks each driver to its adverse (conservative) or favorable
 * (aggressive) end. Band width is therefore caused by stated input uncertainty,
 * not a painted-on multiplier — the honest cone. NRR's low end may be < 1
 * (contraction), so the conservative band can genuinely shrink.
 */

import {
  type Band,
  STAGE_BENCHMARKS,
  STAGE_LABEL,
  classifyStage,
  stageBenchmark,
} from "./benchmarks";
import type { FundingStage, RevenueSegment } from "./benchmarks";
import { liveRaise } from "./raise";
import type { EditableScenario } from "./serialize";
import type {
  BandKey,
  DriverRange,
  PricingMode,
  RevenueActual,
  RevenueConfig,
  RevenueTier,
  Round,
  RoundModel,
} from "./types";

export { DEFAULT_REVENUE, defaultTier, withRevenueDefaults } from "./revenue-defaults";

// ---- Benchmark rails -----------------------------------------------------

/**
 * Per-driver reference points, used both to draw the editor's benchmark rail and
 * to stamp the cap-solver's required drivers. `goodWhenHigher` tells the band
 * picker which end is favorable. `bestInClass` is the "stretch" threshold past
 * which a value reads as top-decile (framed as ambition, never an error).
 */
export interface DriverRail {
  key: DriverKey;
  label: string;
  goodWhenHigher: boolean;
  median: number;
  bestInClass: number;
  /** Format hint for the UI. */
  unit: "pct" | "count" | "money";
}

export type DriverKey =
  | "newAccountsPerMonth"
  | "conversionPct"
  | "monthlyGrowthPct"
  | "annualNrrPct"
  | "monthlyLogoChurnPct";

export const DRIVER_RAILS: Record<DriverKey, DriverRail> = {
  newAccountsPerMonth: { key: "newAccountsPerMonth", label: "New customers / mo", goodWhenHigher: true, median: 3, bestInClass: 15, unit: "count" },
  conversionPct: { key: "conversionPct", label: "Conversion", goodWhenHigher: true, median: 0.25, bestInClass: 0.4, unit: "pct" },
  monthlyGrowthPct: { key: "monthlyGrowthPct", label: "Acquisition ramp (MoM)", goodWhenHigher: true, median: 0.05, bestInClass: 0.1, unit: "pct" },
  annualNrrPct: { key: "annualNrrPct", label: "Net revenue retention", goodWhenHigher: true, median: 1.1, bestInClass: 1.3, unit: "pct" },
  monthlyLogoChurnPct: { key: "monthlyLogoChurnPct", label: "Monthly logo churn", goodWhenHigher: false, median: 0.015, bestInClass: 0.005, unit: "pct" },
};

/** True when a value sits past the best-in-class threshold (top-decile / "stretch"). */
export function isStretch(key: DriverKey, value: number): boolean {
  const rail = DRIVER_RAILS[key];
  return rail.goodWhenHigher ? value > rail.bestInClass : value < rail.bestInClass;
}

// ---- Stage-scaled valuation ----------------------------------------------

/**
 * The funding stage a company at this recurring ARR would typically be raising —
 * the latest stage whose ARR floor it clears. This is what fixes "wrong multiple"
 * complaints: a $5M-ARR company is valued at Series B multiples, not the current
 * pre-seed round's. Below the seed floor, you're in narrative-priced territory.
 */
export function stageForArr(segment: RevenueSegment, arr: number): FundingStage {
  const benches = STAGE_BENCHMARKS[segment];
  let stage = benches[0].stage;
  for (const b of benches) {
    if (arr >= b.arrFloor) stage = b.stage;
  }
  return stage;
}

/** The ARR that typically justifies raising a given stage — the funding-goal → ARR map. */
export function targetForStage(segment: RevenueSegment, stage: FundingStage): number {
  const b = stageBenchmark(segment, stage);
  return b.typicalArr.mid || b.arrFloor || 1_000_000;
}

/** Implied valuation of a recurring-ARR level at the multiple of the stage it implies. */
export function impliedValuationForArr(
  segment: RevenueSegment,
  arr: number,
): { value: Band; stage: FundingStage } {
  const stage = stageForArr(segment, arr);
  const m = stageBenchmark(segment, stage).multiple;
  return { value: { low: arr * m.low, mid: arr * m.mid, high: arr * m.high }, stage };
}

// ---- Output types --------------------------------------------------------

export interface MonthPoint {
  month: number; // 1-based
  newArr: number; // recurring ARR added by new logos this month
  expansionArr: number; // recurring ARR added by expansion (NRR) this month
  churnArr: number; // recurring ARR lost to churn this month
  arr: number; // end-of-month recurring ARR (stock) — the valuation driver
  servicesRevenue: number; // one-time / services revenue recognized this month ($, flow)
  activeAccounts: number;
}

export interface BandSeries {
  key: BandKey;
  points: MonthPoint[];
  endingArr: number; // recurring ARR run-rate at the horizon
  /** Implied valuation of the ending recurring ARR at its stage-scaled multiple. */
  endingValuation: Band;
  endingStage: FundingStage;
}

export interface MilestoneCrossing {
  arr: number; // the milestone ($1M / $2M / $5M)
  impliedValuation: Band; // arr × stage-scaled multiple
  stage: FundingStage; // the stage that ARR implies
  stageLabel: string;
  byBand: Record<BandKey, { month: number | null; quarter: number | null }>;
}

export interface CapSupport {
  /** Lowest band whose ending ARR justifies the round cap; null if none do. */
  band: BandKey | null;
  /** Aggressive ending ARR (the "if we smash it" peak) and its valuation. */
  peakArr: number;
  peakValuation: Band;
  coversCap: boolean;
}

/** How a value reads against the typical ARR band for a stage. */
export type Traction = "early" | "inline" | "ahead";

/**
 * Stage realism context for the cap tie-in. At narrative stages (pre-seed/seed),
 * valuation is set by team & market, not an ARR multiple — so the UI reframes
 * "you need $X ARR" into "typical [stage] rounds close at $low–$high".
 */
export interface StageContext {
  stage: FundingStage;
  label: string;
  typicalArr: Band;
  arrFloor: number;
  narrative: boolean; // pre_seed | seed
  currentArr: number;
  traction: Traction;
}

export interface RevenueContext {
  segment: RevenueSegment;
  stage: FundingStage;
  multiple: Band; // multiple band for the live round's stage (reference)
  typicalArr: Band; // ARR companies typically have at that stage
  arrFloor: number;
  roundCap: number | null; // live round post-money / SAFE cap
  roundName: string | null;
  monthlyBurn: number;
}

export interface RevenueProjection {
  bands: Record<BandKey, BandSeries>;
  milestones: MilestoneCrossing[];
  context: RevenueContext;
  capSupport: CapSupport | null;
  stageContext: StageContext;
  /** Services / one-time revenue summary (band-independent — contracted). */
  services: { recognizedHorizon: number; endingMonthly: number; backlogRemaining: number };
  /** Net-new ARR (first 12mo, base band) ÷ net annual burn. null if no burn. */
  burnMultiple: number | null;
}

const BANDS: BandKey[] = ["conservative", "base", "aggressive"];

// ---- Core math -----------------------------------------------------------

/** Pick the band-appropriate end of a driver range, honoring its direction. */
function pick(r: DriverRange, band: BandKey, goodWhenHigher: boolean): number {
  if (band === "base") return r.base;
  const favorable = goodWhenHigher ? r.high : r.low;
  const adverse = goodWhenHigher ? r.low : r.high;
  return band === "aggressive" ? favorable : adverse;
}

/**
 * Monthly revenue per account for a tier under the chosen pricing mode. The
 * founder's "$/mo per customer" (acv) always counts: pure usage falls back to it
 * when no per-unit metering is configured, so new customers never silently add $0.
 */
function monthlyRevenuePerAccount(tier: RevenueTier, mode: PricingMode): number {
  const seat = tier.acv / 12;
  const usage = (tier.avgUnitsPerAccount ?? 0) * (tier.pricePerUnit ?? 0);
  if (mode === "seat") return seat;
  if (mode === "usage") return usage > 0 ? usage : seat;
  return seat + usage; // hybrid: committed base + usage overage
}

/** Services / one-time revenue recognized in month `m` — band-independent. */
function servicesInMonth(config: RevenueConfig, m: number): number {
  const sv = config.services;
  if (!sv) return 0;
  const span = Math.max(1, Math.round(sv.recognizeOverMonths));
  const fromBacklog = m <= span ? sv.backlog / span : 0;
  return fromBacklog + (sv.ongoingPerMonth ?? 0);
}

// ---- Actuals & anchor -----------------------------------------------------

/** The most recently logged actual (months sort lexicographically as YYYY-MM). */
export function latestActual(config: RevenueConfig): RevenueActual | null {
  const a = config.actuals;
  if (!a || a.length === 0) return null;
  return [...a].sort((x, y) => x.month.localeCompare(y.month))[a.length - 1];
}

/**
 * Where the forecast starts. When actuals exist and re-anchoring is on (default),
 * the latest logged month IS "now" — so the plan always rides reality. Otherwise
 * the typed anchor stands in.
 */
export function effectiveAnchor(config: RevenueConfig): {
  currentArr: number;
  currentCustomers: number;
  recurringStartMonth: number;
  fromActual: RevenueActual | null;
} {
  const a = config.anchor;
  const latest = latestActual(config);
  if (config.useActualsAnchor !== false && latest) {
    return { currentArr: latest.mrr * 12, currentCustomers: latest.customers, recurringStartMonth: 1, fromActual: latest };
  }
  return {
    currentArr: a.currentArr,
    currentCustomers: a.currentCustomers,
    recurringStartMonth: Math.max(1, Math.round(a.recurringStartMonth ?? 1)),
    fromActual: null,
  };
}

/** Average customer lifetime (years) ⇄ monthly logo churn — the founder's units. */
export function monthlyChurnToLifetimeYears(churn: number): number {
  return churn > 0 ? 1 / (churn * 12) : 99;
}
export function lifetimeYearsToMonthlyChurn(years: number): number {
  return years > 0 ? 1 / (years * 12) : 0;
}

/** Project one band's monthly series from the config. */
function projectBand(config: RevenueConfig, band: BandKey, segment: RevenueSegment): BandSeries {
  const horizon = Math.max(1, Math.round(config.horizonMonths));
  const mode = config.pricingMode;
  const tiers = config.tiers;
  const anchor = effectiveAnchor(config);
  const recurringStart = Math.max(1, Math.round(anchor.recurringStartMonth));

  // Per-tier running stock. The recurring anchor (the one real number — the latest
  // logged actual when present, else the typed starting point) lands on the first
  // tier at `recurringStartMonth`. New logos accrue from month 1.
  const state = tiers.map(() => ({ accounts: 0, arr: 0 }));

  const points: MonthPoint[] = [];
  for (let m = 1; m <= horizon; m++) {
    // Recurring anchor switches on at its start month (added to the primary tier).
    if (m === recurringStart && state[0]) {
      state[0].accounts += anchor.currentCustomers;
      state[0].arr += anchor.currentArr;
    }

    let newArr = 0;
    let expansionArr = 0;
    let churnArr = 0;
    let activeAccounts = 0;

    tiers.forEach((tier, i) => {
      const st = state[i];
      const growth = pick(tier.monthlyGrowthPct, band, true);
      const conv = pick(tier.conversionPct, band, true);
      const churn = pick(tier.monthlyLogoChurnPct, band, false);
      const nrr = pick(tier.annualNrrPct, band, true);
      const monthlyExp = Math.pow(nrr, 1 / 12) - 1;
      const revPerAccYr = monthlyRevenuePerAccount(tier, mode) * 12;

      const funnel = pick(tier.newAccountsPerMonth, band, true) * Math.pow(1 + growth, m - 1);
      const newPaying = funnel * conv;
      const churnedAcc = st.accounts * churn;

      const tNewArr = newPaying * revPerAccYr;
      const tChurnArr = st.arr * churn; // revenue churn proportional to logo churn
      const surviving = Math.max(0, st.arr - tChurnArr);
      const tExpArr = surviving * monthlyExp;

      st.accounts = st.accounts - churnedAcc + newPaying;
      st.arr = st.arr + tNewArr - tChurnArr + tExpArr;

      newArr += tNewArr;
      churnArr += tChurnArr;
      expansionArr += tExpArr;
      activeAccounts += st.accounts;
    });

    const arr = state.reduce((s, st) => s + st.arr, 0);
    points.push({ month: m, newArr, expansionArr, churnArr, arr, servicesRevenue: servicesInMonth(config, m), activeAccounts });
  }

  const endingArr = points[points.length - 1]?.arr ?? 0;
  const implied = impliedValuationForArr(segment, endingArr);
  return { key: band, points, endingArr, endingValuation: implied.value, endingStage: implied.stage };
}

/** First month a band's recurring ARR reaches `target`, and the quarter it lands in. */
function crossing(series: BandSeries, target: number): { month: number | null; quarter: number | null } {
  const hit = series.points.find((p) => p.arr >= target);
  if (!hit) return { month: null, quarter: null };
  return { month: hit.month, quarter: Math.ceil(hit.month / 3) };
}

/** Where current recurring ARR sits relative to the stage's typical band. */
function tractionFor(arr: number, typical: Band): Traction {
  if (arr < typical.low) return "early";
  if (arr > typical.high) return "ahead";
  return "inline";
}

// ---- Public API ----------------------------------------------------------

export function projectRevenue(config: RevenueConfig, context: RevenueContext): RevenueProjection {
  const segment = context.segment;
  const bands = {} as Record<BandKey, BandSeries>;
  for (const b of BANDS) bands[b] = projectBand(config, b, segment);

  const milestones: MilestoneCrossing[] = config.milestones.map((arr) => {
    const implied = impliedValuationForArr(segment, arr);
    return {
      arr,
      impliedValuation: implied.value,
      stage: implied.stage,
      stageLabel: STAGE_LABEL[implied.stage],
      byBand: {
        conservative: crossing(bands.conservative, arr),
        base: crossing(bands.base, arr),
        aggressive: crossing(bands.aggressive, arr),
      },
    };
  });

  // Cap support: lowest band whose ending (stage-scaled) valuation covers the cap.
  const cap = context.roundCap;
  const peak = bands.aggressive;
  let capSupport: CapSupport;
  if (cap != null && cap > 0) {
    const covering = BANDS.find((b) => bands[b].endingValuation.mid >= cap) ?? null;
    capSupport = { band: covering, peakArr: peak.endingArr, peakValuation: peak.endingValuation, coversCap: covering != null };
  } else {
    capSupport = { band: null, peakArr: peak.endingArr, peakValuation: peak.endingValuation, coversCap: false };
  }

  // Stage realism — current recurring ARR vs the live round's typical band.
  const stageContext: StageContext = {
    stage: context.stage,
    label: STAGE_LABEL[context.stage],
    typicalArr: context.typicalArr,
    arrFloor: context.arrFloor,
    narrative: context.stage === "pre_seed" || context.stage === "seed",
    currentArr: config.anchor.currentArr,
    traction: tractionFor(config.anchor.currentArr, context.typicalArr),
  };

  // Services summary (band-independent — contracted).
  const sv = config.services;
  const horizon = Math.max(1, Math.round(config.horizonMonths));
  let recognizedHorizon = 0;
  for (let m = 1; m <= horizon; m++) recognizedHorizon += servicesInMonth(config, m);
  const services = {
    recognizedHorizon,
    endingMonthly: servicesInMonth(config, horizon),
    backlogRemaining: Math.max(0, (sv?.backlog ?? 0) - (sv?.paid ?? 0)),
  };

  // Burn multiple: net-new recurring ARR in the first 12 months (base) ÷ net annual burn.
  let burnMultiple: number | null = null;
  if (context.monthlyBurn > 0) {
    const base = bands.base.points;
    const at12 = base[Math.min(12, base.length) - 1]?.arr ?? 0;
    const netNew = at12 - effectiveAnchor(config).currentArr;
    burnMultiple = netNew / (context.monthlyBurn * 12);
  }

  return { bands, milestones, context, capSupport, stageContext, services, burnMultiple };
}

// ---- Book-of-business decomposition & honest range ribbon -----------------

/**
 * The recurring ARR that comes from the EXISTING book only (no new acquisition)
 * — the anchor base churning and expanding forward. Stacking new business on top
 * of this is the "book of business piling up" view.
 */
export function existingBookSeries(config: RevenueConfig, context: RevenueContext): MonthPoint[] {
  const c = structuredClone(config);
  for (const t of c.tiers) t.newAccountsPerMonth = { low: 0, base: 0, high: 0 };
  return projectBand(c, "base", context.segment).points;
}

/**
 * An HONEST, narrow uncertainty ribbon: walk only the two levers the founder set
 * — new customers/mo (±1) and average lifetime (±1yr) — at a flat acquisition
 * rate. Provably non-ballooning (two inputs, fixed step), and every edge is a
 * dial the founder moved. NOT the old 5-driver compounding cone.
 */
export function rangeRibbon(
  config: RevenueConfig,
  context: RevenueContext,
): { low: MonthPoint[]; high: MonthPoint[] } | null {
  const t0 = config.tiers[0];
  if (!t0) return null;
  const baseAcc = t0.newAccountsPerMonth.base;
  const baseLife = monthlyChurnToLifetimeYears(t0.monthlyLogoChurnPct.base);
  const run = (acc: number, lifeYears: number) => {
    const c = structuredClone(config);
    const t = c.tiers[0];
    const a = Math.max(0, acc);
    t.newAccountsPerMonth = { low: a, base: a, high: a };
    t.monthlyGrowthPct = { low: 0, base: 0, high: 0 };
    const ch = lifetimeYearsToMonthlyChurn(Math.max(0.25, lifeYears));
    t.monthlyLogoChurnPct = { low: ch, base: ch, high: ch };
    return projectBand(c, "base", context.segment).points;
  };
  return { low: run(baseAcc - 1, baseLife - 1), high: run(baseAcc + 1, baseLife + 1) };
}

/** Latest logged actual vs what the base plan predicted for that month. */
export interface ActualsDelta {
  month: string;
  actualArr: number;
  actualCustomers: number;
  /** Plan-predicted ARR for that month (forecast anchored at the FIRST actual). */
  planArr: number | null;
  arrDelta: number | null; // actual − plan (>0 ahead)
  /** New customers added vs the plan's monthly rate, over the last logged gap. */
  customersAddedPerMonth: number | null;
  planAddsPerMonth: number;
}

export function actualsVsPlan(config: RevenueConfig, context: RevenueContext): ActualsDelta | null {
  const actuals = config.actuals;
  if (!actuals || actuals.length === 0) return null;
  const sorted = [...actuals].sort((a, b) => a.month.localeCompare(b.month));
  const latest = sorted[sorted.length - 1];
  const planAddsPerMonth = config.tiers[0]
    ? config.tiers[0].newAccountsPerMonth.base * config.tiers[0].conversionPct.base
    : 0;

  // Plan line anchored at the FIRST actual, projected to the latest's month index.
  const monthsBetween = (a: string, b: string) => {
    const [ay, am] = a.split("-").map(Number);
    const [by, bm] = b.split("-").map(Number);
    return (by * 12 + bm) - (ay * 12 + am);
  };
  let planArr: number | null = null;
  if (sorted.length >= 2) {
    const first = sorted[0];
    const span = monthsBetween(first.month, latest.month);
    if (span > 0) {
      const fromFirst: RevenueConfig = {
        ...config,
        useActualsAnchor: false,
        anchor: { currentArr: first.mrr * 12, currentCustomers: first.customers, recurringStartMonth: 1 },
        horizonMonths: Math.max(config.horizonMonths, span + 1),
      };
      const pts = projectBand(fromFirst, "base", context.segment).points;
      planArr = pts[Math.min(span, pts.length) - 1]?.arr ?? null;
    }
  }
  const prev = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
  const gap = prev ? Math.max(1, monthsBetween(prev.month, latest.month)) : null;
  const customersAddedPerMonth = prev && gap ? (latest.customers - prev.customers) / gap : null;

  return {
    month: latest.month,
    actualArr: latest.mrr * 12,
    actualCustomers: latest.customers,
    planArr,
    arrDelta: planArr == null ? null : latest.mrr * 12 - planArr,
    customersAddedPerMonth,
    planAddsPerMonth,
  };
}

// ---- Aggregation ---------------------------------------------------------

export type Granularity = "month" | "quarter" | "year";

export interface PeriodPoint {
  period: number; // 1-based period index
  label: string; // "M12" | "Q4" | "Y1"
  arr: number; // recurring ARR run-rate — last month of the period (stock)
  activeAccounts: number; // stock — last month
  newArr: number; // flow — summed
  expansionArr: number;
  churnArr: number;
  /** Recurring revenue recognized in the period ($, flow = Σ arr/12). */
  recurringRevenue: number;
  /** Services / one-time revenue recognized in the period ($, flow). */
  servicesRevenue: number;
}

/**
 * Roll a band's monthly series up to the chosen granularity. Stocks (ARR,
 * accounts) take the last month of each period; flows (new/expansion/churn,
 * recurring revenue recognized, services) sum.
 */
export function rollupBand(points: MonthPoint[], granularity: Granularity): PeriodPoint[] {
  if (granularity === "month") {
    return points.map((p) => ({
      period: p.month,
      label: `M${p.month}`,
      arr: p.arr,
      activeAccounts: p.activeAccounts,
      newArr: p.newArr,
      expansionArr: p.expansionArr,
      churnArr: p.churnArr,
      recurringRevenue: p.arr / 12,
      servicesRevenue: p.servicesRevenue,
    }));
  }
  const span = granularity === "quarter" ? 3 : 12;
  const prefix = granularity === "quarter" ? "Q" : "Y";
  const buckets = new Map<number, MonthPoint[]>();
  for (const p of points) {
    const period = Math.ceil(p.month / span);
    const arr = buckets.get(period) ?? [];
    arr.push(p);
    buckets.set(period, arr);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([period, ps]) => {
      const last = ps[ps.length - 1];
      return {
        period,
        label: `${prefix}${period}`,
        arr: last.arr,
        activeAccounts: last.activeAccounts,
        newArr: ps.reduce((s, p) => s + p.newArr, 0),
        expansionArr: ps.reduce((s, p) => s + p.expansionArr, 0),
        churnArr: ps.reduce((s, p) => s + p.churnArr, 0),
        recurringRevenue: ps.reduce((s, p) => s + p.arr / 12, 0),
        servicesRevenue: ps.reduce((s, p) => s + p.servicesRevenue, 0),
      };
    });
}

// ---- Reverse-solve (feasibility checker, not a wish-granter) --------------

export interface SolvedDriver {
  key: DriverKey;
  label: string;
  value: number; // the level the reaching band uses for tier[0]
  exceedsBestInClass: boolean;
}

export interface CapSolution {
  targetCap: number;
  requiredArr: number; // stage-consistent ARR whose implied valuation = the cap
  impliedStage: FundingStage; // the stage that cap/ARR implies
  impliedStageLabel: string;
  /** True when the cap implies a pre-seed/seed valuation (narrative, not ARR-driven). */
  narrative: boolean;
  typicalArrAtStage: Band; // ARR companies typically have at the implied stage
  reachedByBand: BandKey | null; // lowest band that gets there in-horizon
  monthReached: number | null;
  quarterReached: number | null;
  /** tier[0] driver levels for the reaching band (or aggressive if none), flagged. */
  drivers: SolvedDriver[];
  /** True when even the aggressive band needs every lever past best-in-class. */
  everyLeverAtEdge: boolean;
}

/**
 * The recurring ARR whose stage-scaled implied valuation equals `targetVal` —
 * self-consistent: arr × multiple(stageForArr(arr)) = targetVal. Walks stages
 * low→high and returns the first arr that lands in its own stage.
 */
export function arrForValuation(segment: RevenueSegment, targetVal: number): number {
  const benches = STAGE_BENCHMARKS[segment]; // in STAGE_ORDER
  for (const b of benches) {
    if (b.multiple.mid <= 0) continue;
    const arr = targetVal / b.multiple.mid;
    if (stageForArr(segment, arr) === b.stage) return arr;
  }
  const top = benches[benches.length - 1];
  return top.multiple.mid > 0 ? targetVal / top.multiple.mid : 0;
}

export function solveForCap(config: RevenueConfig, context: RevenueContext, targetCap: number): CapSolution {
  const segment = context.segment;
  const requiredArr = arrForValuation(segment, targetCap);
  const impliedStage = stageForArr(segment, requiredArr);
  const proj = projectRevenue(config, context);
  const reached = BANDS.find((b) => crossing(proj.bands[b], requiredArr).month != null) ?? null;
  const band = reached ?? "aggressive";
  const cross = crossing(proj.bands[band], requiredArr);

  const tier = config.tiers[0];
  const drivers: SolvedDriver[] = tier
    ? (Object.keys(DRIVER_RAILS) as DriverKey[]).map((key) => {
        const rail = DRIVER_RAILS[key];
        const value = pick(tier[key], band, rail.goodWhenHigher);
        return { key, label: rail.label, value, exceedsBestInClass: isStretch(key, value) };
      })
    : [];

  return {
    targetCap,
    requiredArr,
    impliedStage,
    impliedStageLabel: STAGE_LABEL[impliedStage],
    narrative: impliedStage === "pre_seed" || impliedStage === "seed",
    typicalArrAtStage: stageBenchmark(segment, impliedStage).typicalArr,
    reachedByBand: reached,
    monthReached: cross.month,
    quarterReached: cross.quarter,
    drivers,
    everyLeverAtEdge: drivers.length > 0 && drivers.every((d) => d.exceedsBestInClass),
  };
}

// ---- Target solver (the operating lens: target → gap → what's needed) -----

export interface TargetRequirement {
  kind: "customers" | "newPerMonth" | "acv" | "nrr";
  currentValue: number; // current level (customers: 0 — it's a count to add)
  requiredValue: number; // level needed to hit the target by the horizon
  unit: "count" | "perMonth" | "moneyAnnual" | "pct";
  reachable: boolean; // false when this lever alone can't get there in-horizon
  stretch: boolean; // requiredValue sits past best-in-class
}

export interface TargetSolution {
  target: number;
  horizonMonths: number;
  currentArr: number;
  projectedArr: number; // base plan ARR at the horizon
  gap: number; // target − projected (>0 = short)
  crossingMonth: number | null; // when the base plan reaches the target
  crossingQuarter: number | null;
  onTrack: boolean; // reaches target on/before the horizon
  avgAcv: number; // blended annual contract value
  requirements: TargetRequirement[]; // "any ONE of these gets you there"
}

/** Blended annual ACV, weighted by each tier's new-paying rate. */
function avgAcv(config: RevenueConfig): number {
  const tiers = config.tiers;
  if (!tiers.length) return 0;
  let wsum = 0;
  let w = 0;
  for (const t of tiers) {
    const weight = Math.max(0, t.newAccountsPerMonth.base * t.conversionPct.base) || 1;
    wsum += t.acv * weight;
    w += weight;
  }
  return w > 0 ? wsum / w : tiers[0].acv;
}

/** Base-band recurring ARR at month H (extends the horizon if needed). */
function baseArrAt(config: RevenueConfig, segment: RevenueSegment, H: number): number {
  const c = { ...config, horizonMonths: Math.max(config.horizonMonths, H) };
  const pts = projectBand(c, "base", segment).points;
  return pts[Math.min(H, pts.length) - 1]?.arr ?? 0;
}

/**
 * Bisection: the lever value (applied to tier[0]) that makes base-band ARR at
 * month H equal the target. Assumes ARR rises with the value. Returns null when
 * even `hi` can't reach the target on this lever alone.
 */
function solveLever(
  config: RevenueConfig,
  segment: RevenueSegment,
  H: number,
  target: number,
  mutate: (c: RevenueConfig, v: number) => void,
  lo: number,
  hi: number,
): number | null {
  const at = (v: number) => {
    const c = structuredClone(config);
    mutate(c, v);
    return baseArrAt(c, segment, H);
  };
  if (at(hi) < target) return null;
  if (at(lo) >= target) return lo;
  let a = lo;
  let b = hi;
  for (let i = 0; i < 40; i++) {
    const mid = (a + b) / 2;
    if (at(mid) >= target) b = mid;
    else a = mid;
  }
  return b;
}

/**
 * The operating answer: how close the base plan gets to a revenue target by a
 * date, and the concrete single-lever moves that would close the gap — "add N
 * customers at $X/mo", "M new customers/month", "raise ACV", "lift NRR". Each is
 * solved against the real model and flagged against benchmarks.
 */
export function solveForTarget(
  config: RevenueConfig,
  context: RevenueContext,
  target: number,
  horizonMonths: number,
): TargetSolution {
  const segment = context.segment;
  const H = Math.max(1, Math.round(horizonMonths));
  const series = projectBand({ ...config, horizonMonths: Math.max(config.horizonMonths, H) }, "base", segment);
  const projectedArr = series.points[Math.min(H, series.points.length) - 1]?.arr ?? 0;
  const hit = series.points.find((p) => p.arr >= target);
  const currentArr = effectiveAnchor(config).currentArr;
  const acv = avgAcv(config) || 1;
  const tier = config.tiers[0];

  const requirements: TargetRequirement[] = [];

  // 1) More customers (static): how many net customers beyond today at avg ACV.
  const customersToAdd = Math.max(0, (target - currentArr) / acv);
  requirements.push({
    kind: "customers",
    currentValue: 0,
    requiredValue: Math.ceil(customersToAdd),
    unit: "count",
    reachable: true,
    stretch: false,
  });

  if (tier) {
    const conv = tier.conversionPct.base || 1;

    // 2) New customers / month (sustained, flat) to hit target by H.
    const solvedFunnel = solveLever(
      config,
      segment,
      H,
      target,
      (c, v) => {
        c.tiers[0].newAccountsPerMonth = { low: v, base: v, high: v };
        c.tiers[0].monthlyGrowthPct = { low: 0, base: 0, high: 0 };
      },
      0,
      Math.max(50, tier.newAccountsPerMonth.base * 40 + 50),
    );
    requirements.push({
      kind: "newPerMonth",
      currentValue: tier.newAccountsPerMonth.base * conv,
      requiredValue: solvedFunnel == null ? Infinity : solvedFunnel * conv,
      unit: "perMonth",
      reachable: solvedFunnel != null,
      stretch: solvedFunnel != null && isStretch("newAccountsPerMonth", solvedFunnel),
    });

    // 3) Revenue per customer (raise ACV) to hit target by H.
    const solvedAcv = solveLever(
      config,
      segment,
      H,
      target,
      (c, v) => {
        c.tiers[0].acv = v;
      },
      0,
      tier.acv * 30 + 5_000_000,
    );
    requirements.push({
      kind: "acv",
      currentValue: tier.acv,
      requiredValue: solvedAcv ?? Infinity,
      unit: "moneyAnnual",
      reachable: solvedAcv != null,
      stretch: false,
    });

    // 4) Expansion (lift NRR) alone to hit target by H.
    const solvedNrr = solveLever(
      config,
      segment,
      H,
      target,
      (c, v) => {
        c.tiers[0].annualNrrPct = { low: v, base: v, high: v };
      },
      1.0,
      2.0,
    );
    requirements.push({
      kind: "nrr",
      currentValue: tier.annualNrrPct.base,
      requiredValue: solvedNrr ?? Infinity,
      unit: "pct",
      reachable: solvedNrr != null,
      stretch: solvedNrr != null && isStretch("annualNrrPct", solvedNrr),
    });
  }

  return {
    target,
    horizonMonths: H,
    currentArr,
    projectedArr,
    gap: target - projectedArr,
    crossingMonth: hit?.month ?? null,
    crossingQuarter: hit ? Math.ceil(hit.month / 3) : null,
    onTrack: hit != null && hit.month <= H,
    avgAcv: acv,
    requirements,
  };
}

// ---- Sensitivity (advanced) ----------------------------------------------

export interface SensitivityBar {
  key: DriverKey;
  label: string;
  /** Months the primary milestone moves when this driver improves ~10%. Positive = pulled in. */
  deltaMonths: number;
}

/**
 * Which driver moves the primary milestone most (tier[0], base band ±10%).
 * Milestone timing is ARR-based, so this needs no valuation context.
 */
export function sensitivity(config: RevenueConfig): SensitivityBar[] {
  const tier = config.tiers[0];
  if (!tier || config.milestones.length === 0) return [];
  const target = config.milestones[0];
  // Milestone timing is ARR-based; segment only affects valuation, so use any.
  const baseMonth = crossing(projectBand(config, "base", "ai_native"), target).month;
  if (baseMonth == null) return [];

  const bars = (Object.keys(DRIVER_RAILS) as DriverKey[]).map((key) => {
    const rail = DRIVER_RAILS[key];
    const bumped = structuredClone(config);
    const r = bumped.tiers[0][key];
    const factor = rail.goodWhenHigher ? 1.1 : 0.9; // improve the driver ~10%
    r.base = r.base * factor;
    const m = crossing(projectBand(bumped, "base", "ai_native"), target).month;
    return { key, label: rail.label, deltaMonths: m == null ? 0 : baseMonth - m };
  });
  return bars.sort((a, b) => Math.abs(b.deltaMonths) - Math.abs(a.deltaMonths));
}

// ---- Context builder (reuses the Round studio's benchmark engine) ---------

/**
 * Assemble the projection context from a scenario + its computed model. Reuses
 * `liveRaise` for the cap, `classifyStage`/`stageBenchmark` for the multiple
 * (the SAME source the inverse `revenue.ts` uses), and the model's burn for the
 * efficiency readout. The forward multiple and the inverse implied-ARR ladder
 * therefore always agree.
 */
export function buildRevenueContext(scenario: EditableScenario, model: RoundModel): RevenueContext {
  const segment = scenario.revenueSegment;
  const { round } = liveRaise(scenario);
  const stage = liveStage(scenario.rounds, round);
  const bench = stageBenchmark(segment, stage);
  return {
    segment,
    stage,
    multiple: bench.multiple,
    typicalArr: bench.typicalArr,
    arrFloor: bench.arrFloor,
    roundCap: roundCap(scenario, round),
    roundName: round?.name ?? null,
    monthlyBurn: model.useOfFunds.monthlyBurn,
  };
}

/** Stage of the live round: explicit, else classified from name/position. */
function liveStage(rounds: Round[], round: Round | null) {
  if (!round) return classifyStage("seed", 0, 1);
  if (round.stage) return round.stage;
  const ordered = rounds.slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const index = ordered.findIndex((r) => r.id === round.id);
  return classifyStage(round.name, Math.max(0, index), ordered.length);
}

/** The cap to justify: priced post-money, else the max SAFE cap on the round. */
function roundCap(scenario: EditableScenario, round: Round | null): number | null {
  if (!round) return null;
  if (round.kind === "priced") return round.postMoneyVal ?? null;
  const caps = scenario.investments
    .filter((inv) => inv.roundId === round.id && inv.valuationCap != null)
    .map((inv) => inv.valuationCap as number);
  return caps.length ? Math.max(...caps) : null;
}
