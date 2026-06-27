/**
 * Revenue math for the round studio. Pure functions that turn the founder's
 * modeled valuations into the ARR they'd need to support — per priced round and
 * at the exit — and cross-check each against the empirical ARR-at-stage band.
 *
 * The relationship is `implied ARR = valuation ÷ revenue multiple`, so it inverts:
 * a *higher* multiple means *less* ARR is needed to justify the same valuation.
 *
 * Kept out of the engine on purpose — these read benchmark reference data, not the
 * cap table, so they live alongside the rest of the model as a separate selector
 * (mirroring how returns-client re-runs the engine for its outcome band).
 */

import {
  EXIT_MULTIPLES,
  GROWTH_BASELINE,
  MIN_EXIT_MULTIPLE,
  MULTIPLE_PER_10PTS_GROWTH,
  STAGE_LABEL,
  classifyStage,
  stageBenchmark,
  type Band,
  type FundingStage,
} from "./benchmarks";
import type { ScenarioInput } from "./types";

/** Verdict comparing the ARR a valuation implies against the stage's typical ARR. */
export type RealismKey = "comfortable" | "inline" | "ambitious" | "aggressive";

export interface RealismVerdict {
  key: RealismKey;
  label: string;
  /** One-line plain-English read for a tooltip / caption. */
  note: string;
}

export interface LadderRow {
  roundId: number;
  roundName: string;
  stage: FundingStage;
  stageLabel: string;
  /** True when the stage was inferred (no explicit `Round.stage`) — UI can hint it's a guess. */
  inferred: boolean;
  postMoney: number;
  multiple: Band;
  /** ARR needed to justify the post-money at this stage's multiple. */
  impliedArr: Band;
  /** ARR companies typically have at this stage (the realism band). */
  typicalArr: Band;
  verdict: RealismVerdict;
}

export interface ExitRevenueTarget {
  exitValuation: number;
  /** The stance multiple before the growth flex. */
  baseMultiple: Band;
  /** Multiple after the growth-at-exit (Rule-of-40) adjustment. */
  multiple: Band;
  /** The ± adjustment (in turns of revenue) applied for growth above/below baseline. */
  growthAdjustment: number;
  /** ARR needed to support the exit valuation at the adjusted multiple. */
  impliedArr: Band;
}

/**
 * Invert a valuation through a multiple band into an ARR band. Because ARR =
 * valuation ÷ multiple, the *high* multiple yields the *low* ARR and vice-versa.
 */
export function impliedArrFromValuation(valuation: number, multiple: Band): Band {
  const safe = (m: number) => (m > 0 ? valuation / m : 0);
  return {
    low: safe(multiple.high),
    mid: safe(multiple.mid),
    high: safe(multiple.low),
  };
}

/**
 * How the ARR a valuation *implies* (mid) stacks up against what companies
 * *typically* have at that stage. Below the band = comfortably supported; within
 * = in line; modestly above = ambitious; far above = aggressive (the valuation is
 * running ahead of the revenue companies usually show here).
 */
export function realismVerdict(impliedArr: Band, typicalArr: Band): RealismVerdict {
  const needed = impliedArr.mid;
  if (needed < typicalArr.low) {
    return { key: "comfortable", label: "Comfortable", note: "Implies less ARR than peers raise at — well supported." };
  }
  if (needed <= typicalArr.high) {
    return { key: "inline", label: "In line", note: "Implied ARR sits inside the typical band for this stage." };
  }
  if (needed <= typicalArr.high * 1.75) {
    return { key: "ambitious", label: "Ambitious", note: "Needs more ARR than typical — reachable for strong companies." };
  }
  return { key: "aggressive", label: "Aggressive", note: "Implies ARR well above the stage norm — valuation runs ahead of revenue." };
}

/**
 * Growth flex on the exit multiple: +1× per 10 pts of YoY growth above the 40%
 * baseline (Rule-of-40 sensitivity), symmetric below. Applied to each point in the
 * band and floored so the multiple never collapses below `MIN_EXIT_MULTIPLE`.
 */
export function growthAdjustment(growthAtExit: number): number {
  return ((growthAtExit - GROWTH_BASELINE) / 0.1) * MULTIPLE_PER_10PTS_GROWTH;
}

function flexBand(band: Band, delta: number): Band {
  const adj = (m: number) => Math.max(MIN_EXIT_MULTIPLE, m + delta);
  return { low: adj(band.low), mid: adj(band.mid), high: adj(band.high) };
}

/** The full per-stage ARR ladder for a scenario's priced rounds (in raise order). */
export function stageRevenueLadder(scenario: ScenarioInput): LadderRow[] {
  const priced = scenario.rounds
    .filter((r) => r.kind === "priced" && r.postMoneyVal != null)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  return priced.map((round, index) => {
    const inferred = round.stage == null;
    const stage = round.stage ?? classifyStage(round.name, index, priced.length);
    const bench = stageBenchmark(scenario.revenueSegment, stage);
    const postMoney = round.postMoneyVal ?? 0;
    const impliedArr = impliedArrFromValuation(postMoney, bench.multiple);
    return {
      roundId: round.id,
      roundName: round.name,
      stage,
      stageLabel: STAGE_LABEL[stage],
      inferred,
      postMoney,
      multiple: bench.multiple,
      impliedArr,
      typicalArr: bench.typicalArr,
      verdict: realismVerdict(impliedArr, bench.typicalArr),
    };
  });
}

/** The ARR needed to support the modeled exit valuation, flexed by growth-at-exit. */
export function exitRevenueTarget(scenario: ScenarioInput): ExitRevenueTarget {
  const baseMultiple = EXIT_MULTIPLES[scenario.revenueSegment][scenario.multipleStance];
  const delta = growthAdjustment(scenario.growthAtExit);
  const multiple = flexBand(baseMultiple, delta);
  return {
    exitValuation: scenario.exitValuation,
    baseMultiple,
    multiple,
    growthAdjustment: delta,
    impliedArr: impliedArrFromValuation(scenario.exitValuation, multiple),
  };
}
