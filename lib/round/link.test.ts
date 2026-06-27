import assert from "node:assert/strict";

import type { Scenario } from "@/db/schema";
import { baseScenario } from "./fixtures";
import { DEFAULT_SAFE_CAP, findInvestorCheck, plannedCheckFor, resolveCrmInvestorId, securedByInvestor, type CrmInvestorRef } from "./link";
import { liveRaise } from "./raise";
import { serializeScenario, toScenarioInput, type EditableScenario } from "./serialize";
import type { Investment, Round } from "./types";

/**
 * CRM ↔ round link helpers and the investorId round-trip. Run with:
 * pnpm test:link
 */
let passed = 0;
function ok(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
}

// ── findInvestorCheck ────────────────────────────────────────────────────────
const checks: Investment[] = [
  { id: 1, roundId: 1, investor: "Sequoia", investorId: 10, amount: 100, instrument: "safe_post" },
  { id: 2, roundId: 1, investor: "a16z", amount: 50, instrument: "safe_post" }, // unlinked
  { id: 3, roundId: 2, investor: "Sequoia", investorId: 10, amount: 200, instrument: "equity" },
];

ok(findInvestorCheck(checks, 1, 10, "Sequoia")?.id === 1, "matches by investorId within the round");
ok(findInvestorCheck(checks, 1, 99, "A16Z")?.id === 2, "falls back to a case-insensitive name match");
ok(findInvestorCheck(checks, 1, 99, "Unknown") === undefined, "no match returns undefined");
ok(
  findInvestorCheck(
    [{ id: 1, roundId: 1, investor: "Sequoia", investorId: 10, amount: 100, instrument: "safe_post" }],
    1,
    99,
    "Sequoia",
  ) === undefined,
  "a check linked to a different investor is never matched by name",
);

// ── plannedCheckFor ──────────────────────────────────────────────────────────
const safeRound: Round = { id: 1, name: "Pre-Seed", kind: "safe" };
const pricedRound: Round = { id: 2, name: "Seed", kind: "priced", postMoneyVal: 20_000_000 };

const safeCheck = plannedCheckFor(safeRound, 7, "Boldstart", 42);
ok(safeCheck.investorId === 7 && safeCheck.investor === "Boldstart", "carries the investor link + name");
ok(safeCheck.id === 42 && safeCheck.roundId === 1, "uses the supplied id + round");
ok(safeCheck.amount === 0 && safeCheck.status === "planned", "new check is planned with no amount yet");
ok(safeCheck.instrument === "safe_post" && safeCheck.valuationCap === DEFAULT_SAFE_CAP, "SAFE round → capped post-money SAFE");

const pricedCheck = plannedCheckFor(pricedRound, 7, "Boldstart", 43);
ok(pricedCheck.instrument === "equity" && pricedCheck.valuationCap === null, "priced round → equity, no cap");

// ── resolveCrmInvestorId ─────────────────────────────────────────────────────
const roster = [
  { id: 10, name: "Sequoia" },
  { id: 11, name: "Jane Doe" },
];
ok(resolveCrmInvestorId({ investor: "Anything", investorId: 10 }, roster) === 10, "explicit link wins regardless of name");
ok(resolveCrmInvestorId({ investor: "  jane doe ", investorId: null }, roster) === 11, "unlinked check resolves by case-insensitive name");
ok(resolveCrmInvestorId({ investor: "Pre-seed lead (T1)", investorId: null }, roster) === null, "placeholder names stay unresolved");

// The investments list passes InvestorOption rows (id/name/logoSrc) straight in;
// the extra field must not break resolution by id or by name.
const optionRoster = [
  { id: 10, name: "Sequoia", logoSrc: "/logos/sequoia.png" },
  { id: 11, name: "Jane Doe", logoSrc: null },
];
ok(resolveCrmInvestorId({ investor: "Sequoia", investorId: 10 }, optionRoster) === 10, "InvestorOption refs resolve by explicit link");
ok(resolveCrmInvestorId({ investor: "jane doe", investorId: null }, optionRoster) === 11, "InvestorOption refs resolve by name match");

// ── securedByInvestor ────────────────────────────────────────────────────────
// The Setup → CRM writeback: committed/paid dollars summed per CRM investor,
// matching by explicit link or by name. Mirrors the kanban column gap that left
// a name-typed committed check ($25k) uncounted on its investor row.
const liveChecks: Investment[] = [
  { id: 1, roundId: 1, investor: "Jane Doe", amount: 25_000, instrument: "safe_post", status: "committed" }, // name-only, no link
  { id: 2, roundId: 1, investor: "John Smith", investorId: 158, amount: 10_000, instrument: "safe_post", status: "committed" },
  { id: 3, roundId: 1, investor: "Sequoia", investorId: 10, amount: 50_000, instrument: "safe_post", status: "planned" }, // not secured yet
  { id: 4, roundId: 1, investor: "Pre-seed lead (T1)", amount: 5_000, instrument: "safe_post", status: "committed" }, // placeholder, unresolved
];
const securedRoster: CrmInvestorRef[] = [
  { id: 152, name: "Jane Doe" },
  { id: 158, name: "John Smith" },
  { id: 10, name: "Sequoia" },
];
const secured = securedByInvestor(liveChecks, securedRoster);
ok(secured.get(152) === 25_000, "name-typed committed check resolves to its CRM investor's secured total");
ok(secured.get(158) === 10_000, "explicitly linked committed check is summed");
ok(secured.get(10) === 0, "an in-round investor with only planned checks reports 0 (clears stale commits)");
ok(!secured.has(0) && secured.size === 3, "placeholder (unresolved) checks are skipped");

// ── investorId survives the serialize round-trip ─────────────────────────────
const linked: Investment = {
  ...baseScenario.investments[3],
  investorId: 123,
};
const input = { ...baseScenario, investments: [...baseScenario.investments.slice(0, 3), linked, ...baseScenario.investments.slice(4)] };
const row = { id: 1, name: "Base", data: serializeScenario(input), isDefault: true } as Scenario;
const parsed = toScenarioInput(row);
const reLinked = parsed.investments.find((i) => i.investor === linked.investor);
ok(reLinked?.investorId === 123, "investorId persists through serialize → toScenarioInput");

// ── liveRaise: a linked planned check adds to planned, not secured ───────────
const scenario: EditableScenario = {
  ...baseScenario,
  id: 1,
  isDefault: true,
  rounds: [{ id: 1, name: "Pre-Seed", kind: "safe", sortOrder: 1, targetAmount: 1_000_000 }],
  investments: [
    { id: 1, roundId: 1, investor: "Lead", investorId: 5, amount: 500_000, instrument: "safe_post", status: "committed" },
  ],
};
const before = liveRaise(scenario);
ok(before.fill.secured === 500_000 && before.fill.planned === 500_000, "baseline: one committed check");

const withPlanned: EditableScenario = {
  ...scenario,
  investments: [...scenario.investments, plannedCheckFor(scenario.rounds[0], 8, "Angel", 2)],
};
const after = liveRaise(withPlanned);
ok(after.fill.planned === 500_000, "planned (zero-amount) check leaves the planned total unchanged");
ok(after.fill.secured === 500_000, "an added planned check does not change secured capital");
ok(after.checks.some((c) => c.investorId === 8), "the linked planned check lands in the live round");

console.log(`link.test.ts: ${passed} assertions passed`);
