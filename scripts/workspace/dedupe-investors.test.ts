import assert from "node:assert/strict";

import type { Investor } from "../../db/schema";
import {
  bestStatus,
  bestTier,
  completenessScore,
  domainsIn,
  isDuplicate,
  pickSurvivor,
  reconcile,
  statusRank,
} from "./dedupe-lib";

/**
 * Unit tests for the dedupe survivor-selection + field-reconciliation helpers.
 * This path deletes rows, so the reconciliation rules are worth pinning down.
 * Run with: tsx scripts/workspace/dedupe-investors.test.ts
 */
let passed = 0;
function check(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
}

/** Minimal Investor factory — every column null unless overridden. */
function inv(partial: Partial<Investor>): Investor {
  return { id: 0, name: "X", status: "Not started", starred: false, ...partial } as Investor;
}

const noActivity = (ids: number[]) =>
  new Map(ids.map((id) => [id, { meetings: 0, tasks: 0, drafts: 0, objections: 0, signals: 0 }]));

// statusRank — funnel order, parked below all.
check(statusRank("Committed") > statusRank("Outreach sent"), "Committed ranks above Outreach sent");
check(statusRank("Outreach sent") > statusRank("Not started"), "Outreach sent ranks above Not started");
check(statusRank("Passed") === -1, "Passed is parked (-1)");

// bestStatus — most advanced wins; engaged beats parked; falls back when all parked.
check(bestStatus(["Not started", "Met"]) === "Met", "bestStatus picks Met");
check(bestStatus(["Passed", "Replied"]) === "Replied", "engaged beats parked");
check(bestStatus(["Passed", null]) === "Passed", "all-parked falls back to non-null");

// bestTier — A>B>C.
check(bestTier("B", "A") === "A", "A beats B");
check(bestTier("C", null) === "C", "tier beats null");
check(bestTier(null, null) === null, "no tier → null");

// domainsIn — non-freemail domains only.
check(domainsIn("Jane Doe <jane@foo.vc>").has("foo.vc"), "extracts firm domain");
check(!domainsIn("Jane <jane@gmail.com>").has("gmail.com"), "freemail excluded");
check(domainsIn(null).size === 0, "null contact → empty");

// completenessScore — counts filled enrichment fields.
check(completenessScore(inv({ about: "x", website: "https://y.com" })) === 2, "two filled fields → 2");
check(completenessScore(inv({})) === 0, "empty row → 0");

// pickSurvivor — richer/more-active row wins; tiebreak = oldest id.
const sparse = inv({ id: 10, name: "Foo Capital" });
const rich = inv({ id: 11, name: "Foo Capital", about: "a", whyFit: "b", website: "https://f.com" });
const picked = pickSurvivor([sparse, rich], noActivity([10, 11]));
check(picked.survivor.id === 11 && picked.losers[0].id === 10, "richer row survives");

const twinA = inv({ id: 3, name: "Bar VC" });
const twinB = inv({ id: 7, name: "Bar VC" });
const tie = pickSurvivor([twinB, twinA], noActivity([3, 7]));
check(tie.survivor.id === 3, "tie → oldest (lowest id) survives");

// reconcile — fill gaps, take strongest pipeline state, append merge note.
const survivor = inv({ id: 1, name: "Acme", status: "Outreach sent", fit: 5, about: null, starred: false });
const loser = inv({ id: 2, name: "Acme", status: "Met", fit: 8, about: "Acme is a seed fund", starred: true });
const patch = reconcile(survivor, [loser], "2026-06-17");
check(patch.about === "Acme is a seed fund", "fills empty about from loser");
check(patch.status === "Met", "takes more-advanced status");
check(patch.fit === 8, "takes max fit");
check(patch.starred === true, "starred OR'd true");
check(typeof patch.notes === "string" && patch.notes.includes("Merged duplicate #2"), "notes carry merge provenance");

// isDuplicate — guards against the false positives the live dry-run surfaced.
const MIN = 0.85;
check(
  !isDuplicate(inv({ id: 1, name: "Root Ventures" }), inv({ id: 2, name: "Robot Ventures" }), MIN),
  "Root Ventures ≠ Robot Ventures (below 0.85)",
);
check(
  !isDuplicate(inv({ id: 1, name: "Zed Angels" }), inv({ id: 2, name: "Zed Ventures" }), MIN),
  "tiny key 'zed' needs a shared domain — not merged on name alone",
);
check(
  isDuplicate(
    inv({ id: 1, name: "Zed Angels", contact: "a@zed.vc" }),
    inv({ id: 2, name: "Zed Ventures", contact: "b@zed.vc" }),
    MIN,
  ),
  "tiny key + shared domain → duplicate",
);
check(
  isDuplicate(inv({ id: 1, name: "First Round" }), inv({ id: 2, name: "First Round Capital" }), MIN),
  "First Round ↔ First Round Capital → duplicate",
);
check(
  !isDuplicate(inv({ id: 1, name: "Hustle Fund" }), inv({ id: 2, name: "Freestyle Capital" }), MIN),
  "different firms → not duplicate",
);

console.log(`dedupe-investors.test.ts: ${passed} checks passed.`);
