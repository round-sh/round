import assert from "node:assert/strict";

import { stageBenchmark } from "./benchmarks";
import {
  DEFAULT_REVENUE,
  actualsVsPlan,
  arrForValuation,
  defaultTier,
  effectiveAnchor,
  existingBookSeries,
  impliedValuationForArr,
  isStretch,
  lifetimeYearsToMonthlyChurn,
  monthlyChurnToLifetimeYears,
  projectRevenue,
  rangeRibbon,
  rollupBand,
  sensitivity,
  solveForCap,
  solveForTarget,
  stageForArr,
  type RevenueContext,
} from "./revenue-projection";
import type { RevenueConfig } from "./types";

/**
 * Forward revenue projection math — bands, anchor, pricing modes, services
 * stream, stage-scaled valuation, milestone crossings, reverse-solve, rollup.
 * Run: pnpm test:revenue-projection
 */
let passed = 0;
function ok(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
}
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// A seed-stage context; valuation now scales with the stage the ARR implies,
// so these reference fields don't drive the per-ARR valuation anymore.
const seed = stageBenchmark("ai_native", "seed");
const ctx: RevenueContext = {
  segment: "ai_native",
  stage: "seed",
  multiple: seed.multiple,
  typicalArr: seed.typicalArr,
  arrFloor: seed.arrFloor,
  roundCap: 60_000_000,
  roundName: "Seed",
  monthlyBurn: 100_000,
};

const r = (low: number, base: number, high: number) => ({ low, base, high });

// ── Band ordering: conservative ≤ base ≤ aggressive ──────────────────────────
{
  const proj = projectRevenue({ ...DEFAULT_REVENUE, anchor: { currentArr: 200_000, currentCustomers: 20 } }, ctx);
  ok(proj.bands.conservative.endingArr <= proj.bands.base.endingArr, "conservative ≤ base");
  ok(proj.bands.base.endingArr <= proj.bands.aggressive.endingArr, "base ≤ aggressive");
}

// ── Pricing modes: one paying account, no growth/churn/expansion ─────────────
{
  const tier = {
    ...defaultTier(1),
    newAccountsPerMonth: r(1, 1, 1),
    conversionPct: r(1, 1, 1),
    monthlyGrowthPct: r(0, 0, 0),
    monthlyLogoChurnPct: r(0, 0, 0),
    annualNrrPct: r(1, 1, 1),
    acv: 12_000,
    avgUnitsPerAccount: 10,
    pricePerUnit: 100,
  };
  const base = (mode: RevenueConfig["pricingMode"]): RevenueConfig => ({
    ...DEFAULT_REVENUE,
    pricingMode: mode,
    horizonMonths: 1,
    tiers: [tier],
  });
  ok(near(projectRevenue(base("seat"), ctx).bands.base.points[0].arr, 12_000), "seat: 1 acct = $12k ARR");
  ok(near(projectRevenue(base("usage"), ctx).bands.base.points[0].arr, 12_000), "usage: 10×$100×12 = $12k ARR");
  ok(near(projectRevenue(base("hybrid"), ctx).bands.base.points[0].arr, 24_000), "hybrid: seat + usage = $24k ARR");

  // Usage mode with NO per-unit metering falls back to $/mo (acv) — new customers
  // must never silently add $0 (the "trajectory just declines" bug).
  const noUnits = { ...tier, avgUnitsPerAccount: 0, pricePerUnit: 0 };
  ok(near(projectRevenue({ ...base("usage"), tiers: [noUnits] }, ctx).bands.base.points[0].arr, 12_000), "usage w/o units falls back to acv ($12k)");
}

// ── Anchor seeds month 0; recurringStartMonth defers it ──────────────────────
{
  const idle = { ...defaultTier(1), newAccountsPerMonth: r(0, 0, 0), monthlyLogoChurnPct: r(0, 0, 0), annualNrrPct: r(1, 1, 1) };
  const now: RevenueConfig = { ...DEFAULT_REVENUE, horizonMonths: 6, anchor: { currentArr: 500_000, currentCustomers: 50 }, tiers: [idle] };
  ok(near(projectRevenue(now, ctx).bands.base.points[0].arr, 500_000), "anchor ARR carries to month 1");

  const later: RevenueConfig = { ...now, anchor: { currentArr: 500_000, currentCustomers: 50, recurringStartMonth: 4 } };
  const pts = projectRevenue(later, ctx).bands.base.points;
  ok(pts[0].arr === 0 && near(pts[3].arr, 500_000), "recurringStartMonth=4 → ARR starts in month 4");
}

// ── Services stream: recognized over a window, kept out of ARR ───────────────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    horizonMonths: 12,
    anchor: { currentArr: 0, currentCustomers: 0 },
    tiers: [{ ...defaultTier(1), newAccountsPerMonth: r(0, 0, 0) }],
    services: { backlog: 100_000, paid: 25_000, recognizeOverMonths: 4 },
  };
  const proj = projectRevenue(cfg, ctx);
  ok(near(proj.bands.base.points[0].servicesRevenue, 25_000), "services: $100k over 4 mo = $25k/mo");
  ok(proj.bands.base.points[4].servicesRevenue === 0, "services stop after the recognition window");
  ok(proj.bands.base.points[0].arr === 0, "services revenue is NOT counted as ARR");
  ok(near(proj.services.recognizedHorizon, 100_000), "all backlog recognized within the horizon");
  ok(near(proj.services.backlogRemaining, 75_000), "backlog remaining nets out the paid portion");
}

// ── Conservative band can contract (NRR < 1, churn high, no new business) ─────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    anchor: { currentArr: 1_000_000, currentCustomers: 100 },
    tiers: [{ ...defaultTier(1), newAccountsPerMonth: r(0, 0, 0), monthlyLogoChurnPct: r(0.0, 0.02, 0.05), annualNrrPct: r(0.9, 1.0, 1.1) }],
  };
  ok(projectRevenue(cfg, ctx).bands.conservative.endingArr < 1_000_000, "conservative shrinks below the starting book");
}

// ── Stage-scaled valuation fixes the "wrong multiple" problem ────────────────
{
  ok(stageForArr("ai_native", 250_000) === "pre_seed", "$250k ARR → pre-seed");
  ok(stageForArr("ai_native", 1_000_000) === "series_a", "$1M ARR → Series A (clears the floor)");
  ok(stageForArr("ai_native", 5_000_000) === "series_b", "$5M ARR → Series B");

  const proj = projectRevenue({ ...DEFAULT_REVENUE, anchor: { currentArr: 1_000_000, currentCustomers: 50 } }, ctx);
  const ev = proj.bands.base.endingValuation;
  const expect = impliedValuationForArr("ai_native", proj.bands.base.endingArr).value;
  ok(near(ev.mid, expect.mid), "ending valuation uses the stage-scaled multiple, not the current round's");

  const m5 = proj.milestones.find((m) => m.arr === 5_000_000)!;
  ok(m5.stage === "series_b" && near(m5.impliedValuation.mid, 5_000_000 * stageBenchmark("ai_native", "series_b").multiple.mid), "$5M milestone valued at Series B multiple");
}

// ── solveForCap: stage-consistent, narrative-aware ───────────────────────────
{
  const big = solveForCap(DEFAULT_REVENUE, ctx, 60_000_000);
  ok(near(big.requiredArr * stageBenchmark("ai_native", big.impliedStage).multiple.mid, 60_000_000), "$60M round-trips at its implied stage multiple");
  ok(big.impliedStage === "series_a" && !big.narrative, "$60M cap implies a Series A (ARR-driven, not narrative)");

  const small = solveForCap(DEFAULT_REVENUE, ctx, 15_000_000);
  ok(small.narrative && (small.impliedStage === "pre_seed" || small.impliedStage === "seed"), "$15M cap implies a narrative (pre-seed/seed) stage");
  ok(small.drivers.length === 5, "solver reports all five headline drivers");
  ok(isStretch("annualNrrPct", 1.4) && !isStretch("annualNrrPct", 1.1), "NRR 1.4 is stretch; 1.1 is not");
  ok(near(arrForValuation("ai_native", 15_000_000), 500_000), "$15M at pre-seed 30× ≈ $500k ARR (reference, not a requirement)");
}

// ── Stage context flags narrative stages + traction ──────────────────────────
{
  const proj = projectRevenue({ ...DEFAULT_REVENUE, anchor: { currentArr: 120_000, currentCustomers: 5 } }, ctx);
  ok(proj.stageContext.narrative, "seed is a narrative stage");
  ok(proj.stageContext.traction === "inline", "$120k ARR is in-line for the seed band (which starts at $0 — many seed cos pre-revenue)");
}

// ── Burn multiple ────────────────────────────────────────────────────────────
{
  const proj = projectRevenue({ ...DEFAULT_REVENUE, anchor: { currentArr: 100_000, currentCustomers: 10 } }, ctx);
  const at12 = proj.bands.base.points[Math.min(12, proj.bands.base.points.length) - 1].arr;
  ok(near(proj.burnMultiple!, (at12 - 100_000) / (100_000 * 12)), "burn multiple = net-new ARR (12mo) ÷ annual burn");
  ok(projectRevenue(DEFAULT_REVENUE, { ...ctx, monthlyBurn: 0 }).burnMultiple === null, "no burn ⇒ null burn multiple");
}

// ── Rollup: stocks last-of-period, flows sum (incl. services + recurring) ─────
{
  const proj = projectRevenue({ ...DEFAULT_REVENUE, services: { backlog: 90_000, recognizeOverMonths: 9 } }, ctx);
  const monthly = proj.bands.base.points;
  const q = rollupBand(monthly, "quarter");
  ok(q[0].arr === monthly[2].arr, "Q1 ARR (stock) = month 3 ARR");
  ok(near(q[0].newArr, monthly[0].newArr + monthly[1].newArr + monthly[2].newArr), "Q1 new ARR (flow) = sum of months 1–3");
  ok(near(q[0].servicesRevenue, 30_000), "Q1 services (flow) = 3 × $10k/mo");
  ok(q[0].recurringRevenue > 0, "rollup carries recurring revenue recognized");
  ok(rollupBand(monthly, "month").length === monthly.length, "monthly rollup is 1:1");
}

// ── Target solver: gap + concrete single-lever requirements ──────────────────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    anchor: { currentArr: 120_000, currentCustomers: 5 },
    tiers: [{ ...defaultTier(1), acv: 24_000, newAccountsPerMonth: r(2, 2, 2), conversionPct: r(1, 1, 1) }],
  };
  const sol = solveForTarget(cfg, ctx, 1_000_000, 18);
  ok(sol.currentArr === 120_000 && sol.target === 1_000_000, "target solution carries current + target");
  ok(sol.requirements.length === 4, "four single-lever scenarios returned");

  const customers = sol.requirements.find((req) => req.kind === "customers")!;
  ok(customers.requiredValue === Math.ceil((1_000_000 - 120_000) / 24_000), "customers-to-add = gap ÷ ACV (37 at $24k)");

  const perMonth = sol.requirements.find((req) => req.kind === "newPerMonth")!;
  ok(perMonth.reachable && perMonth.requiredValue > perMonth.currentValue, "new-customers/month requirement exceeds the current 2/mo");

  // Solving the new-per-month lever should actually hit the target at the horizon.
  const tuned: RevenueConfig = {
    ...cfg,
    tiers: [{ ...cfg.tiers[0], newAccountsPerMonth: r(perMonth.requiredValue, perMonth.requiredValue, perMonth.requiredValue) }],
  };
  const check = projectRevenue({ ...tuned, horizonMonths: 18 }, ctx).bands.base.points[17].arr;
  ok(near(check, 1_000_000, 0.03), "applying the solved rate lands within 3% of the target at month 18");

  // An impossibly soon target makes single levers unreachable, not NaN.
  const tight = solveForTarget(cfg, ctx, 50_000_000, 6);
  ok(tight.requirements.some((req) => !req.reachable), "unreachable target flags levers, doesn't crash");
}

// ── Lifetime ⇄ churn converters round-trip ───────────────────────────────────
{
  ok(near(lifetimeYearsToMonthlyChurn(3), 1 / 36), "3-yr lifetime = 1/36 monthly churn");
  ok(near(monthlyChurnToLifetimeYears(1 / 36), 3), "1/36 churn = 3-yr lifetime");
}

// ── Actuals re-anchor the forecast (auto, with override) ─────────────────────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    anchor: { currentArr: 100_000, currentCustomers: 5 },
    tiers: [{ ...defaultTier(1), acv: 24_000, newAccountsPerMonth: r(2, 2, 2) }],
    actuals: [
      { month: "2026-04", customers: 8, mrr: 16_000 },
      { month: "2026-06", customers: 12, mrr: 24_000 },
    ],
  };
  const a = effectiveAnchor(cfg);
  ok(a.currentArr === 24_000 * 12 && a.currentCustomers === 12, "anchor re-bases to the latest actual ($288k, 12 customers)");
  ok(effectiveAnchor({ ...cfg, useActualsAnchor: false }).currentArr === 100_000, "undo (useActualsAnchor:false) falls back to the typed anchor");
  ok(near(projectRevenue(cfg, ctx).bands.base.points[0].arr, 288_000, 0.2), "projection starts from the logged actual, not the typed anchor");

  const d = actualsVsPlan(cfg, ctx)!;
  ok(d.month === "2026-06" && d.actualCustomers === 12, "delta reads the latest actual");
  ok(d.customersAddedPerMonth === (12 - 8) / 2, "added-per-month = (12−8) over the 2-month gap");
}

// ── Book-of-business: existing book + new business = total ───────────────────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    anchor: { currentArr: 200_000, currentCustomers: 8 },
    tiers: [{ ...defaultTier(1), acv: 24_000, newAccountsPerMonth: r(2, 2, 2) }],
  };
  const proj = projectRevenue(cfg, ctx);
  const existing = existingBookSeries(cfg, ctx);
  const m = 12;
  ok(existing[m].arr <= proj.bands.base.points[m].arr, "existing book ≤ total ARR (new business is the rest)");
  ok(existing[0].arr > 0, "existing book carries the anchor from month 1");
}

// ── Honest ribbon: narrow, ordered, two-lever ────────────────────────────────
{
  const cfg: RevenueConfig = {
    ...DEFAULT_REVENUE,
    anchor: { currentArr: 200_000, currentCustomers: 8 },
    tiers: [{ ...defaultTier(1), acv: 24_000, newAccountsPerMonth: r(3, 3, 3) }],
  };
  const ribbon = rangeRibbon(cfg, ctx)!;
  const end = cfg.horizonMonths - 1;
  ok(ribbon.low[end].arr < ribbon.high[end].arr, "ribbon low < high");
  const spread = ribbon.high[end].arr / Math.max(1, ribbon.low[end].arr);
  ok(spread < 4, "two-lever ribbon stays narrow (no exploding bands)");
}

// ── Sensitivity returns ranked drivers ───────────────────────────────────────
{
  const bars = sensitivity({ ...DEFAULT_REVENUE, anchor: { currentArr: 300_000, currentCustomers: 20 } });
  ok(bars.length > 0, "sensitivity returns at least one driver bar");
  ok(Math.abs(bars[0].deltaMonths) >= Math.abs(bars[bars.length - 1].deltaMonths), "bars sorted by impact");
}

console.log(`\n  revenue-projection.test.ts — ${passed} assertions passed\n`);
