/**
 * Founder-studio model. Everything is itemized: named founders, an ordered list
 * of rounds, named investments per round, equity grants, and use-of-funds spend
 * rows. The engine walks the rounds and produces an itemized cap table, returns,
 * burn/runway, and founder outcomes.
 */

import type { ExitStance, FundingStage, RevenueSegment } from "./benchmarks";

export type Instrument = "safe_post" | "safe_pre" | "equity";
export type RoundKind = "safe" | "priced";
export type SpendKind = "headcount" | "opex";
/** Where a check stands: modeled only, verbally/legally committed, or wired. */
export type InvestmentStatus = "planned" | "committed" | "paid";

export interface Founder {
  id?: number;
  name: string;
  kind: "founder" | "cofounder";
  shares: number;
  sortOrder?: number;
}

export interface Round {
  id: number; // local stable id (DB id or seed index)
  name: string;
  kind: RoundKind;
  sortOrder?: number;
  // priced rounds only:
  postMoneyVal?: number | null;
  poolRefreshTargetPct?: number | null; // unallocated pool target as fraction of post; null = no refresh
  founderSecondaryPct?: number | null; // % of remaining founder shares sold for cash at this round
  yearsToExit?: number | null; // for IRR; also used for SAFE rounds
  targetAmount?: number | null; // raise target ($); committed+paid checks fill it
  stage?: FundingStage | null; // funding stage for revenue benchmarking; null = inferred from name/order
}

export interface Investment {
  id?: number;
  roundId: number;
  investor: string;
  /** CRM investor link (db `investors.id`); null/undefined = free-typed name. */
  investorId?: number | null;
  amount: number;
  instrument: Instrument;
  valuationCap?: number | null; // SAFE cap ($)
  discount?: number | null; // SAFE discount (0..1)
  status?: InvestmentStatus; // undefined = "planned" (modeled, not yet secured)
  sortOrder?: number;
}

export interface Grant {
  id?: number;
  role: string;
  count: number;
  equityPctEach: number; // grant each as a fraction of the cap at strike
  vestingYears: number;
  cliffMonths: number;
  strike?: number | null;
  beforeRoundId?: number | null; // applied entering this priced round; null = before the first priced round
  category?: string | null;
  sortOrder?: number;
}

export interface SpendItem {
  id?: number;
  label: string;
  category: string; // tag the spend rolls up into
  kind: SpendKind;
  // headcount:
  count?: number | null;
  salaryEach?: number | null; // annual, per head
  burdenPct?: number | null; // uplift on salary (employer taxes, benefits…), 0..1; null = DEFAULT_BURDEN_PCT, explicit 0 = unburdened
  startMonth?: number | null;
  // opex:
  monthlyAmount?: number | null;
  sortOrder?: number;
}

// ---- Revenue projection (Growth section) ----

/** How a tier charges. Seat = ACV/year; usage = units × price; hybrid = both. */
export type PricingMode = "seat" | "usage" | "hybrid";

/** Which confidence band a projection run represents. */
export type BandKey = "conservative" | "base" | "aggressive";

/**
 * Honest per-driver uncertainty. `base` is the founder's central estimate;
 * `low`/`high` are the adverse/favorable ends the bands are built from. For
 * "bad-when-bigger" drivers (churn) `low` is still the favorable end — the
 * engine picks the band-appropriate end per driver, not blindly low/high.
 */
export interface DriverRange {
  low: number;
  base: number;
  high: number;
}

/**
 * One customer motion. A founder starts with a single blended tier; more tiers
 * (Solo / Mid-market / Enterprise) are a progressive reveal. Drivers carry
 * ranges so the conservative/base/aggressive cone is *caused* by stated input
 * uncertainty rather than a painted-on multiplier.
 */
export interface RevenueTier {
  id: number; // local stable id (nextLocalId convention)
  name: string;
  newAccountsPerMonth: DriverRange; // qualified accounts entering the funnel in month 1
  conversionPct: DriverRange; // 0..1 — fraction that converts to paying
  monthlyGrowthPct: DriverRange; // MoM growth of newAccountsPerMonth (the dominant uncertainty)
  annualNrrPct: DriverRange; // net revenue retention; low end may be < 1 (contraction)
  monthlyLogoChurnPct: DriverRange; // 0..1 monthly logo churn
  acv: number; // annual committed value / account ($) — seat & hybrid base
  // usage / hybrid (advanced reveal):
  avgUnitsPerAccount?: number; // billable units / account / month
  pricePerUnit?: number; // $ per unit
  grossMarginPct?: number; // 0..1 — feeds efficiency readout (NOT a valuation gate)
  cac?: number; // $ to acquire one account (advanced) — feeds CAC payback
  sortOrder?: number;
}

/**
 * The revenue model attached to a scenario. Optional on ScenarioInput so legacy
 * documents parse unchanged; `toScenarioInput` substitutes DEFAULT_REVENUE.
 * Implied valuation is NOT stored here — it's derived at compute time from the
 * scenario's `revenueSegment` + the live round's stage via lib/round/benchmarks,
 * so the Growth section and the Round studio never disagree on multiples.
 */
/**
 * Contracted / one-time / services revenue — recognized over a delivery window,
 * NOT counted as ARR. Tracked separately because investors value recurring ARR
 * at a multiple but discount (or exclude) services. Drives total revenue & cash,
 * never the valuation.
 */
export interface ServicesRevenue {
  backlog: number; // contracted services not yet recognized ($)
  paid?: number; // already collected, context only ($)
  recognizeOverMonths: number; // spread the backlog over this many months
  ongoingPerMonth?: number; // new services bookings beyond the backlog ($/mo)
}

/** One logged month of real traction — the founder's actuals. */
export interface RevenueActual {
  month: string; // "YYYY-MM"
  customers: number;
  mrr: number; // $ / month recurring
}

export interface RevenueConfig {
  pricingMode: PricingMode; // default "seat"; usage/hybrid behind advanced
  horizonMonths: number; // projection length (default 36)
  startMonth?: number; // label offset; default 1
  /**
   * Month-0 anchor — the one real recurring traction number, founder-entered.
   * `currentArr` is recurring ARR only (services live in `services`).
   * `recurringStartMonth` lets contracted recurring begin later (e.g. after a
   * services/implementation phase). When `actuals` exist and `useActualsAnchor`
   * is on, the projection re-anchors off the latest logged month instead.
   */
  anchor: { currentArr: number; currentCustomers: number; recurringStartMonth?: number };
  /** One-time / services revenue stream, kept out of ARR. */
  services?: ServicesRevenue;
  tiers: RevenueTier[]; // defaults to ONE blended tier
  milestones: number[]; // ARR thresholds to surface, e.g. [1e6, 2e6, 5e6]
  /** The saved goal: a funding milestone (stage), the ARR it implies (editable), and the deadline. */
  goalStage?: FundingStage;
  target?: number;
  goalHorizonMonths?: number;
  /** Logged monthly actuals (per-scenario). Latest re-anchors the forecast. */
  actuals?: RevenueActual[];
  /** When true (default), the forecast starts from the latest logged actual. */
  useActualsAnchor?: boolean;
  /** Field paths the founder has edited → provenance (everything else = seeded). */
  edited: string[];
}

export interface ScenarioInput {
  id?: number;
  name: string;

  initialPoolShares: number; // unallocated option pool today

  // Exit / returns levers
  exitValuation: number;
  txnFeePct: number; // transaction fees (banker / legal) on gross sale
  serviceFeePct: number; // advisory / escrow / success fees on gross sale
  debtPayoff: number; // senior debt repaid at exit ($) — editable as $ or % of exit
  capGainsTaxPct: number;
  applyQsbs: boolean;
  qsbsCapPerHolder: number;

  // Founder intent — the team-ownership floor to stay above (shared across surfaces).
  teamFloor: number;

  // Revenue benchmarking — which multiple track to read, how aggressive the exit
  // multiple is, and the YoY growth assumed at exit (flexes the exit multiple).
  revenueSegment: RevenueSegment;
  multipleStance: ExitStance;
  growthAtExit: number; // YoY revenue growth at exit (fraction); drives the Rule-of-40 multiple flex

  // Use of funds
  totalBudget: number; // cash available to spend (manual override)
  budgetFollowsRaise: boolean; // when true, budget = checks in the live raise round (totalBudget ignored)

  founders: Founder[];
  rounds: Round[];
  investments: Investment[];
  grants: Grant[];
  spend: SpendItem[];

  // Revenue projection (Growth section). Optional → legacy docs parse unchanged.
  revenue?: RevenueConfig;
}

// ---- Engine outputs ----

export type HolderKind =
  | "founder"
  | "cofounder"
  | "investor"
  | "esop"
  | "pool"
  | "secondary";

export interface StageRef {
  roundId: number | "today";
  label: string;
}

export interface Holder {
  key: string;
  label: string;
  kind: HolderKind;
  roundName?: string;
  investmentId?: number; // source Investment.id for investor holders (per-check ownership)
  invested: number | null; // cash basis (named investments); null = sweat/granted
  /** Share count at each stage (today + after each priced round). */
  shares: number[];
  /** Ownership fraction at each stage. */
  pct: number[];
}

export interface ReturnRow {
  key: string;
  label: string;
  kind: HolderKind;
  roundName?: string;
  invested: number | null;
  finalPct: number;
  gross: number;
  fees: number;
  debt: number;
  tax: number;
  /** Tax avoided via the QSBS gain exclusion (0 when QSBS is off). */
  qsbsSaved: number;
  net: number;
  moic: number | null;
  netMoic: number | null;
  irr: number | null;
}

export interface BurnMonth {
  month: number;
  total: number;
  cumulative: number;
  remaining: number;
}

export interface CategoryRollup {
  category: string;
  monthly: number;
  total: number; // over runway
  pctOfBurn: number;
  kinds: SpendKind[];
}

export interface SecondaryRow {
  sellPct: number;
  sharesSold: number;
  cash: number;
  founderPctRetained: number;
}

export interface RoundModel {
  stages: StageRef[]; // index-aligned with Holder.shares / pct
  totals: number[]; // total shares per stage
  pricedRounds: { roundId: number; name: string; pricePerShare: number; postMoneyVal: number }[];
  safePct: number; // total SAFE ownership at conversion (as-converted, pre new money)
  holders: Holder[];
  returns: ReturnRow[];
  returnsTotal: {
    invested: number;
    gross: number;
    fees: number;
    debt: number;
    tax: number;
    /** Total tax avoided via the QSBS gain exclusion (0 when QSBS is off). */
    qsbsSaved: number;
    net: number;
  };
  useOfFunds: {
    budget: number; // effective budget driving runway
    raisedCash: number; // checks in the live raise round, any kind (the auto-follow source)
    monthlyBurn: number; // steady-state monthly burn once all spend is active
    runwayMonths: number;
    plan12moCost: number; // cost of the plan's first 12 months (staggered starts bill fewer)
    categories: CategoryRollup[];
    schedule: BurnMonth[];
  };
  founder: {
    bridge: { stage: string; teamPct: number; founderPct: number }[];
    founderPctFinal: number;
    cofounderPctFinal: number;
    teamPctFinal: number;
    /** Founder ownership × the modeled exit valuation — value at exit. */
    founderRetainedValueAtExit: number;
    /** Founder ownership × the last priced post-money — paper value today. */
    founderRetainedValueLastRound: number;
    founderSecondaryCash: number;
    secondarySensitivity: SecondaryRow[];
  };
}
