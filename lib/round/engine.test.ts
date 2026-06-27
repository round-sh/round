import assert from "node:assert/strict";

import { forceFounderPct } from "./cap-math";
import { runModel } from "./engine";
import { baseScenario } from "./fixtures";
import { niceCeil, roundFillSummary, spendMonthly, spendWithCategory } from "./select";
import type { Founder, SpendItem } from "./types";

/**
 * Golden tests: the itemized Base scenario must reproduce the source workbook's
 * outputs. Run with: pnpm test:engine
 */
let passed = 0;
function near(actual: number, expected: number, tol: number, label: string) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ≈ ${expected}, got ${actual} (Δ ${Math.abs(actual - expected)} > ${tol})`,
  );
  passed += 1;
}

const m = runModel(baseScenario);

// Stages: today, post-seed, post-series-A
near(m.totals.length, 3, 0, "stage count");
near(m.totals[0], 13_333_333.33, 1, "T0 (shares today)");
near(m.totals[1], 19_379_844.96, 1, "T_seed");
near(m.totals[2], 26_235_658.92, 1, "T_seriesA");
near(m.safePct, 0.14, 1e-9, "SAFE conversion %");

near(m.founder.founderPctFinal, 0.3811606193, 1e-6, "founder % post-A");
near(m.founder.cofounderPctFinal, 0.07623212386, 1e-6, "cofounder % post-A");
near(m.founder.teamPctFinal, 0.4573927432, 1e-6, "founding team % post-A");

// Ownership at each stage sums to 1.
for (const [i, stage] of m.stages.entries()) {
  const sum = m.holders.reduce((acc, h) => acc + h.pct[i], 0);
  near(sum, 1, 1e-9, `ownership sums to 1 @ ${stage.label}`);
}

// Itemized holders present (named SAFEs + seed/A investors).
const investorRows = m.holders.filter((h) => h.kind === "investor");
near(investorRows.length, 9, 0, "itemized investor count (5 SAFE + 2 seed + 2 A)");

// Returns at a $500M exit.
near(m.returnsTotal.gross, 500_000_000, 1, "total gross @ exit");
near(m.returnsTotal.fees, 15_000_000, 1, "total transaction fees");
near(m.returnsTotal.tax, 82_944_958.83, 200, "total capital gains tax");
near(m.returnsTotal.net, 402_055_041.2, 200, "total net cash to cap table");

// Use of funds.
near(m.useOfFunds.monthlyBurn, 111_111.11, 1, "monthly burn");
near(m.useOfFunds.runwayMonths, 18, 0.01, "runway months");

// Debt + service fees reduce net proceeds. Layer a $20M debt payoff (senior) and
// a 2% service fee on top of the Base scenario, then check the waterfall.
const withDeductions = runModel({ ...baseScenario, debtPayoff: 20_000_000, serviceFeePct: 0.02 });
near(withDeductions.returnsTotal.gross, 500_000_000, 1, "gross unchanged by deductions");
near(withDeductions.returnsTotal.debt, 20_000_000, 1, "total debt payoff @ exit");
// Fees are now (txn 3% + service 2%) = 5% of gross.
near(withDeductions.returnsTotal.fees, 25_000_000, 1, "total fees (txn + service)");
// Net drops by the extra debt + service fee, partly offset by a smaller taxable
// gain (less proceeds ⇒ less tax). Reconciles to gross − debt − fees − tax.
const t = withDeductions.returnsTotal;
near(t.net, t.gross - t.debt - t.fees - t.tax, 1, "net reconciles to gross − debt − fees − tax");
assert.ok(t.net < m.returnsTotal.net, "net is lower once debt + service fees apply");

// Staggered starts: a hire starting M7 burns nothing for 6 months, so the
// runway stretches past the steady-state budget ÷ burn approximation.
const lateHire: SpendItem = {
  label: "Late hire",
  category: "Headcount",
  kind: "headcount",
  count: 1,
  salaryEach: 120_000,
  burdenPct: 0, // unburdened on purpose — this test is about start months
  startMonth: 7,
  sortOrder: 99,
};
const staggered = runModel({ ...baseScenario, spend: [...baseScenario.spend, lateHire] });
const mb = m.useOfFunds.monthlyBurn;
const budget = m.useOfFunds.budget;
near(staggered.useOfFunds.monthlyBurn, mb + 10_000, 1e-6, "steady-state burn includes late hire");
// First 6 months burn at the base rate; the remainder at the higher rate.
near(
  staggered.useOfFunds.runwayMonths,
  6 + (budget - 6 * mb) / (mb + 10_000),
  1e-6,
  "runway respects start months",
);

// Category over-runway totals bill each line from its own start month, so the
// rollup reconciles exactly to the budget even with staggered starts.
const catTotal = staggered.useOfFunds.categories.reduce((a, c) => a + c.total, 0);
near(catTotal, budget, 1, "Σ category over-runway totals == budget");
const hc = staggered.useOfFunds.categories.find((c) => c.category === "Headcount")!;
const payrollMonthly = (7 * 133_333.33) / 12;
near(
  hc.total,
  payrollMonthly * staggered.useOfFunds.runwayMonths +
    10_000 * (staggered.useOfFunds.runwayMonths - 6),
  1,
  "Headcount total bills the late hire from M7",
);

// Re-categorizing converts the row shape both ways while preserving monthly cost.
const lump: SpendItem = { label: "Payroll lump", category: "Headcount", kind: "opex", monthlyAmount: 50_000 };
const asTeam = spendWithCategory(lump, "Headcount"); // normalize a legacy row
assert.equal(asTeam.kind, "headcount", "Headcount category derives headcount kind");
near(spendMonthly(asTeam), 50_000, 1e-9, "monthly preserved entering Team");
const asOpex = spendWithCategory(asTeam, "Compute");
assert.equal(asOpex.kind, "opex", "non-Team category derives opex kind");
near(spendMonthly(asOpex), 50_000, 1e-9, "monthly preserved leaving Team");
passed += 2; // the two kind checks above

// Burden: a headcount line bills heads × salary ÷ 12 × (1 + burden), and the
// engine's burn picks up the uplift. Rows without burdenPct bill at the
// standard default (salaries are never base-only); explicit 0 bills base.
const burdened: SpendItem = {
  label: "Burdened hire",
  category: "Headcount",
  kind: "headcount",
  count: 2,
  salaryEach: 120_000,
  burdenPct: 0.25,
  sortOrder: 99,
};
near(spendMonthly(burdened), 25_000, 1e-9, "loaded monthly applies burden");
near(spendMonthly({ ...burdened, burdenPct: null }), 24_000, 1e-9, "null burden bills the default uplift");
near(spendMonthly({ ...burdened, burdenPct: 0 }), 20_000, 1e-9, "explicit zero burden bills salary base");
const withBurden = runModel({ ...baseScenario, spend: [...baseScenario.spend, burdened] });
near(withBurden.useOfFunds.monthlyBurn, m.useOfFunds.monthlyBurn + 25_000, 1e-6, "engine burn includes burden");
// Leaving Team collapses to the loaded monthly so the cost survives the conversion.
near(spendMonthly(spendWithCategory(burdened, "Compute")), 25_000, 1e-9, "loaded monthly preserved leaving Team");

// Fill verdict: planned checks vs target raise, with a ±0.5% "at target" band.
const fillBase = { secured: 0, paid: 0 };
assert.equal(roundFillSummary({ target: 3_000_000, planned: 2_000_000, ...fillBase }).status, "below", "fill: below");
assert.equal(roundFillSummary({ target: 3_000_000, planned: 3_000_000, ...fillBase }).status, "at", "fill: exactly at");
assert.equal(roundFillSummary({ target: 3_000_000, planned: 3_400_000, ...fillBase }).status, "above", "fill: above");
assert.equal(roundFillSummary({ target: 3_000_000, planned: 3_010_000, ...fillBase }).status, "at", "fill: within epsilon above");
assert.equal(roundFillSummary({ target: 3_000_000, planned: 2_990_000, ...fillBase }).status, "at", "fill: within epsilon below");
assert.equal(roundFillSummary({ target: 3_000_000, planned: 2_980_000, ...fillBase }).status, "below", "fill: just past epsilon");
assert.equal(roundFillSummary({ target: 0, planned: 1_000_000, ...fillBase }).status, "no-target", "fill: no target");
passed += 7;
{
  const f = roundFillSummary({ target: 2_000_000, planned: 0, ...fillBase });
  assert.equal(f.status, "below", "fill: empty round is below");
  near(f.delta, -2_000_000, 0, "fill: delta is -target with no checks");
  near(f.fillPct, 0, 0, "fill: pct 0 with no checks");
  passed += 1;
}
near(roundFillSummary({ target: 4_000_000, planned: 5_000_000, ...fillBase }).fillPct, 1.25, 1e-9, "fill: pct over target");

// Budget follows the live raise round regardless of kind. In Base the live
// raise is the Pre-Seed SAFE round ($2M of checks, target not yet secured).
near(m.useOfFunds.raisedCash, 2_000_000, 0, "budget: live raise = Pre-Seed checks");

// A priced live raise funds the budget too (it used to read $0 because only
// SAFE-round checks counted, freezing runway/schedule/rollup at zero).
const pricedRaise = runModel({
  ...baseScenario,
  rounds: [
    { id: 1, name: "Seed", kind: "priced", sortOrder: 1, postMoneyVal: 20_000_000, targetAmount: 4_000_000, yearsToExit: 7 },
  ],
  investments: [
    { roundId: 1, investor: "Seed lead", amount: 3_000_000, instrument: "equity", status: "committed", sortOrder: 1 },
    { roundId: 1, investor: "Follow-on", amount: 1_000_000, instrument: "equity", status: "planned", sortOrder: 2 },
  ],
  grants: [],
});
near(pricedRaise.useOfFunds.raisedCash, 4_000_000, 0, "budget: priced live raise counts");
near(pricedRaise.useOfFunds.budget, 4_000_000, 0, "budget follows the priced raise");
assert.ok(pricedRaise.useOfFunds.runwayMonths > 0, "runway is live under a priced raise");
passed += 1;

// Once a round's target is fully secured the live raise advances, and the
// budget follows the next round's checks ($4M of Seed money in Base).
const securedFirst = runModel({
  ...baseScenario,
  investments: baseScenario.investments.map((inv) =>
    inv.roundId === 1 ? { ...inv, status: "paid" as const } : inv,
  ),
});
near(securedFirst.useOfFunds.raisedCash, 4_000_000, 0, "budget advances with the live raise");

// Every target covered: the budget falls back to the last round with checks
// (Series A, $9M) instead of snapping to $0.
const allFilled = runModel({
  ...baseScenario,
  rounds: baseScenario.rounds.map((r) => ({ ...r, targetAmount: 1 })),
  investments: baseScenario.investments.map((inv) => ({ ...inv, status: "paid" as const })),
});
near(allFilled.useOfFunds.raisedCash, 9_000_000, 0, "budget falls back to last round with checks");

// 12-month plan cost: flat plans bill 12 × steady burn; a hire starting M7
// bills only 6 of the 12 months.
near(m.useOfFunds.plan12moCost, 12 * mb, 1e-6, "12-mo plan bills a flat year");
near(staggered.useOfFunds.plan12moCost, 12 * mb + 6 * 10_000, 1e-6, "12-mo plan respects start months");

// niceCeil snaps slider ceilings to 1/2.5/5×10^n, floored at $1M.
near(niceCeil(0), 1_000_000, 0, "niceCeil: floor at 1M");
near(niceCeil(800_000), 1_000_000, 0, "niceCeil: sub-floor snaps to 1M");
near(niceCeil(1_000_000), 1_000_000, 0, "niceCeil: exact 1M");
near(niceCeil(3_200_000), 5_000_000, 0, "niceCeil: 3.2M → 5M");
near(niceCeil(2_400_000), 2_500_000, 0, "niceCeil: 2.4M → 2.5M");
near(niceCeil(8_000_000), 10_000_000, 0, "niceCeil: 8M → 10M");
near(niceCeil(12_000_000), 25_000_000, 0, "niceCeil: 12M → 25M");

// forceFounderPct: typed percentages stick across sequential edits — the pool
// absorbs the delta at a fixed total, so 75% then 15% lands exactly on 75/15.
{
  const a: Founder = { name: "A", kind: "founder", shares: 500_000 };
  const b: Founder = { name: "B", kind: "cofounder", shares: 500_000 };
  const step1 = forceFounderPct([a, b], a, 0.75, 1_000_000);
  const total1 = step1.founders.reduce((s, f) => s + f.shares, 0) + step1.poolShares;
  near(total1, 2_000_000, 0, "forceFounderPct: total fixed after edit 1");
  near(step1.founders[0].shares / total1, 0.75, 1e-9, "forceFounderPct: A pinned at 75%");

  const step2 = forceFounderPct(step1.founders, step1.founders[1], 0.15, step1.poolShares);
  const total2 = step2.founders.reduce((s, f) => s + f.shares, 0) + step2.poolShares;
  near(step2.founders[0].shares / total2, 0.75, 1e-9, "forceFounderPct: A still 75% after editing B");
  near(step2.founders[1].shares / total2, 0.15, 1e-9, "forceFounderPct: B pinned at 15%");
  near(step2.poolShares / total2, 0.1, 1e-9, "forceFounderPct: pool holds the remaining 10%");
}

// forceFounderPct: pool exhausted — floors at 0 and grows the total; the typed
// % is still exact, others dilute.
{
  const a: Founder = { name: "A", kind: "founder", shares: 500_000 };
  const b: Founder = { name: "B", kind: "cofounder", shares: 500_000 };
  const out = forceFounderPct([a, b], a, 0.75, 0);
  near(out.poolShares, 0, 0, "forceFounderPct: pool floors at 0");
  const total = out.founders.reduce((s, f) => s + f.shares, 0);
  near(out.founders[0].shares / total, 0.75, 1e-6, "forceFounderPct: exact % with empty pool");
}

// forceFounderPct: lowering a founder's % returns shares to the pool.
{
  const a: Founder = { name: "A", kind: "founder", shares: 900_000 };
  const out = forceFounderPct([a], a, 0.5, 100_000);
  near(out.founders[0].shares, 500_000, 0, "forceFounderPct: shares shrink on decrease");
  near(out.poolShares, 500_000, 0, "forceFounderPct: pool grows on decrease");
}

console.log(`✓ engine golden tests passed (${passed} assertions)`);
