import assert from "node:assert/strict";

import { classifyStage } from "./benchmarks";
import { baseScenario } from "./fixtures";
import {
  exitRevenueTarget,
  growthAdjustment,
  impliedArrFromValuation,
  realismVerdict,
  stageRevenueLadder,
} from "./revenue";
import type { ScenarioInput } from "./types";

/**
 * Revenue benchmarking math — implied ARR, realism verdicts, the stage ladder,
 * and the exit growth flex. Run with: pnpm test:revenue
 */
let passed = 0;
function ok(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
}
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// ── impliedArrFromValuation (inverse band) ───────────────────────────────────
const band = impliedArrFromValuation(100_000_000, { low: 10, mid: 20, high: 40 });
ok(near(band.mid, 5_000_000), "mid: $100M ÷ 20× = $5M");
ok(near(band.low, 2_500_000), "low ARR uses the HIGH multiple ($100M ÷ 40×)");
ok(near(band.high, 10_000_000), "high ARR uses the LOW multiple ($100M ÷ 10×)");
ok(band.low < band.mid && band.mid < band.high, "higher multiple ⇒ less ARR needed");
ok(impliedArrFromValuation(100_000_000, { low: 0, mid: 0, high: 0 }).mid === 0, "zero multiple is safe (no divide-by-zero)");

// ── Worked check from the research: $150M AI Series B ÷ 28× ≈ $5.4M, in band ──
const worked = impliedArrFromValuation(150_000_000, { low: 18, mid: 28, high: 38 });
ok(near(worked.mid, 5_357_142, 0.01), "$150M ÷ 28× ≈ $5.36M");
ok(realismVerdict(worked, { low: 5_000_000, mid: 7_500_000, high: 10_000_000 }).key === "inline", "lands in the $5–10M Series B band → in line");

// ── realismVerdict thresholds ────────────────────────────────────────────────
const typical = { low: 5_000_000, mid: 7_500_000, high: 10_000_000 };
ok(realismVerdict({ low: 0, mid: 3_000_000, high: 0 }, typical).key === "comfortable", "below band → comfortable");
ok(realismVerdict({ low: 0, mid: 7_000_000, high: 0 }, typical).key === "inline", "within band → in line");
ok(realismVerdict({ low: 0, mid: 15_000_000, high: 0 }, typical).key === "ambitious", "modestly above (≤1.75×) → ambitious");
ok(realismVerdict({ low: 0, mid: 30_000_000, high: 0 }, typical).key === "aggressive", "far above → aggressive");

// ── growthAdjustment (Rule-of-40 flex, centered on 40%) ──────────────────────
ok(near(growthAdjustment(0.4), 0), "baseline 40% growth ⇒ no adjustment");
ok(near(growthAdjustment(0.5), 1), "+10 pts growth ⇒ +1×");
ok(near(growthAdjustment(0.2), -2), "−20 pts growth ⇒ −2×");

// ── exitRevenueTarget: growth flexes the multiple, ARR moves inversely ────────
const slow = exitRevenueTarget({ ...baseScenario, exitValuation: 500_000_000, growthAtExit: 0.4 });
const fast = exitRevenueTarget({ ...baseScenario, exitValuation: 500_000_000, growthAtExit: 0.6 });
ok(fast.multiple.mid > slow.multiple.mid, "faster growth ⇒ higher exit multiple");
ok(fast.impliedArr.mid < slow.impliedArr.mid, "faster growth ⇒ less ARR needed for the same exit");
ok(exitRevenueTarget({ ...baseScenario, growthAtExit: 0 }).multiple.low >= 2, "multiple is floored at 2× even at zero growth");

// ── classifyStage: name patterns win, position is the fallback ────────────────
ok(classifyStage("Pre-Seed", 0, 3) === "pre_seed", "Pre-Seed → pre_seed");
ok(classifyStage("Seed", 1, 3) === "seed", "Seed → seed");
ok(classifyStage("Series A", 2, 3) === "series_a", "Series A → series_a");
ok(classifyStage("Series B extension", 3, 4) === "series_b", "Series B extension → series_b");
ok(classifyStage("Bridge round", 1, 3) === "series_a", "unrecognized name falls back to position (index 1 → series_a)");

// ── stageRevenueLadder over the base fixture ─────────────────────────────────
const ladder = stageRevenueLadder(baseScenario as ScenarioInput);
ok(ladder.length === 2, "ladder covers the two priced rounds (Seed, Series A) — SAFE pre-seed excluded");
ok(ladder[0].stage === "seed" && ladder[1].stage === "series_a", "explicit Round.stage is honored");
ok(ladder.every((r) => !r.inferred), "fixture rounds carry explicit stages (not inferred)");
ok(ladder[1].impliedArr.mid > 0 && ladder[1].postMoney === 60_000_000, "Series A row reads its $60M post-money");

console.log(`\n  revenue.test.ts — ${passed} assertions passed\n`);
