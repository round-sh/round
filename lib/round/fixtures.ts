import { DEFAULT_REVENUE } from "./revenue-defaults";
import type { ScenarioInput } from "./types";

/**
 * "Base" scenario in the itemized model — the workbook defaults, expressed as
 * named founders, rounds, investments, grants, and spend. The golden tests assert
 * this reproduces the workbook's outputs.
 */
export const baseScenario: ScenarioInput = {
  name: "Base",
  initialPoolShares: 1_333_333.3333333333, // 10% of a 13.33M fully-diluted base today

  exitValuation: 500_000_000,
  txnFeePct: 0.03,
  serviceFeePct: 0,
  debtPayoff: 0,
  capGainsTaxPct: 0.28,
  applyQsbs: true,
  qsbsCapPerHolder: 10_000_000,
  teamFloor: 0.5,
  totalBudget: 2_000_000,
  budgetFollowsRaise: true,

  revenueSegment: "ai_native",
  multipleStance: "base",
  growthAtExit: 0.4,

  founders: [
    { name: "Founder", kind: "founder", shares: 10_000_000, sortOrder: 1 },
    { name: "Technical cofounder", kind: "cofounder", shares: 2_000_000, sortOrder: 2 },
  ],

  rounds: [
    { id: 1, name: "Pre-Seed", kind: "safe", sortOrder: 1, yearsToExit: 8, targetAmount: 2_000_000, stage: "pre_seed" },
    { id: 2, name: "Seed", kind: "priced", sortOrder: 2, postMoneyVal: 20_000_000, poolRefreshTargetPct: null, founderSecondaryPct: 0, yearsToExit: 7, stage: "seed" },
    { id: 3, name: "Series A", kind: "priced", sortOrder: 3, postMoneyVal: 60_000_000, poolRefreshTargetPct: 0.1, founderSecondaryPct: 0, yearsToExit: 5.5, stage: "series_a" },
  ],

  investments: [
    // Pre-seed SAFEs (round 1)
    { roundId: 1, investor: "Pre-seed lead (T1)", amount: 350_000, instrument: "safe_post", valuationCap: 12_000_000, status: "paid", sortOrder: 1 },
    { roundId: 1, investor: "Angel — T1", amount: 50_000, instrument: "safe_post", valuationCap: 12_000_000, status: "paid", sortOrder: 2 },
    { roundId: 1, investor: "Pre-seed lead (T2)", amount: 1_000_000, instrument: "safe_post", valuationCap: 15_000_000, status: "committed", sortOrder: 3 },
    { roundId: 1, investor: "Angel — T2", amount: 300_000, instrument: "safe_post", valuationCap: 15_000_000, status: "planned", sortOrder: 4 },
    { roundId: 1, investor: "Strategic — T2", amount: 300_000, instrument: "safe_post", valuationCap: 15_000_000, status: "planned", sortOrder: 5 },
    // Seed priced (round 2) — $4M new money
    { roundId: 2, investor: "Seed lead fund", amount: 3_000_000, instrument: "equity", sortOrder: 6 },
    { roundId: 2, investor: "Seed follow-on", amount: 1_000_000, instrument: "equity", sortOrder: 7 },
    // Series A priced (round 3) — $9M new money
    { roundId: 3, investor: "Series A lead", amount: 7_000_000, instrument: "equity", sortOrder: 8 },
    { roundId: 3, investor: "Series A pro-rata", amount: 2_000_000, instrument: "equity", sortOrder: 9 },
  ],

  grants: [
    // Pre-seed grants (struck entering Seed) — 5.25% of today
    { role: "Founding engineer — ML", count: 1, equityPctEach: 0.025, vestingYears: 4, cliffMonths: 12, beforeRoundId: 2, category: "Headcount", sortOrder: 1 },
    { role: "Founding engineer — infra", count: 1, equityPctEach: 0.0125, vestingYears: 4, cliffMonths: 12, beforeRoundId: 2, category: "Headcount", sortOrder: 2 },
    { role: "Founding engineer — applied", count: 1, equityPctEach: 0.0075, vestingYears: 4, cliffMonths: 12, beforeRoundId: 2, category: "Headcount", sortOrder: 3 },
    { role: "Advisors", count: 3, equityPctEach: 0.0025, vestingYears: 2, cliffMonths: 0, beforeRoundId: 2, category: "Advisory", sortOrder: 4 },
    // Seed→A grants (struck entering Series A) — 4.8% of post-seed
    { role: "Head of Research / VP Eng", count: 1, equityPctEach: 0.01, vestingYears: 4, cliffMonths: 12, beforeRoundId: 3, category: "Headcount", sortOrder: 5 },
    { role: "Staff engineers", count: 4, equityPctEach: 0.005, vestingYears: 4, cliffMonths: 12, beforeRoundId: 3, category: "Headcount", sortOrder: 6 },
    { role: "Forward-deployed eng", count: 2, equityPctEach: 0.004, vestingYears: 4, cliffMonths: 12, beforeRoundId: 3, category: "Headcount", sortOrder: 7 },
    { role: "DevRel / GTM", count: 1, equityPctEach: 0.005, vestingYears: 4, cliffMonths: 12, beforeRoundId: 3, category: "Headcount", sortOrder: 8 },
    { role: "Engineers", count: 2, equityPctEach: 0.0025, vestingYears: 4, cliffMonths: 12, beforeRoundId: 3, category: "Headcount", sortOrder: 9 },
  ],

  spend: [
    // Headcount: 7 heads × $133,333.33 ÷ 12 ≈ the workbook's $77,777.78/mo payroll line.
    // burdenPct 0: the workbook's payroll line is already fully loaded — a null
    // here would re-apply the default uplift and break golden parity.
    { label: "Team / payroll", category: "Headcount", kind: "headcount", count: 7, salaryEach: 133_333.33, burdenPct: 0, startMonth: 1, sortOrder: 1 },
    { label: "Developer activation", category: "Marketing", kind: "opex", monthlyAmount: 11_111.11, sortOrder: 2 },
    { label: "Compute / infrastructure", category: "Compute", kind: "opex", monthlyAmount: 11_111.11, sortOrder: 3 },
    { label: "Software / tools", category: "Tools", kind: "opex", monthlyAmount: 2_222.22, sortOrder: 4 },
    { label: "G&A / legal / ops", category: "Legal", kind: "opex", monthlyAmount: 5_555.56, sortOrder: 5 },
    { label: "Contingency / buffer", category: "Other", kind: "opex", monthlyAmount: 3_333.33, sortOrder: 6 },
  ],

  // Revenue model — one blended motion seeded from research defaults (the founder
  // grows into Solo / Mid-market / Enterprise tiers). All values labeled "seeded".
  revenue: structuredClone(DEFAULT_REVENUE),
};
