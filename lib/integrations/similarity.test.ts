import assert from "node:assert/strict";

import { DUP_THRESHOLD, findPossibleDuplicate, nameKey, nameSimilarity } from "./similarity";

/**
 * Unit tests for the sync-add duplicate flag. Run with:
 *   tsx lib/integrations/similarity.test.ts
 */
let passed = 0;
function check(cond: boolean, label: string) {
  assert.ok(cond, label);
  passed += 1;
}

// nameKey strips case, punctuation, and generic firm stopwords.
check(nameKey("First Round Capital") === "first round", "nameKey strips 'capital'");
check(nameKey("Pelion Venture Partners") === "pelion", "nameKey strips 'venture partners'");
check(nameKey("2048 Ventures") === "2048", "nameKey keeps numeric token");

// Identical-after-normalization → flagged at 1.0.
check(nameSimilarity("First Round Capital", "First Round") === 1, "suffix-only diff → 1.0");
check(nameSimilarity("Pelion", "Pelion Venture Partners") === 1, "stopword-only diff → 1.0");

// Acronym vs full name — the hard case the matcher misses.
check(nameSimilarity("FRC", "First Round Capital") >= DUP_THRESHOLD, "acronym FRC ↔ First Round Capital flagged");

// Typo / near-spelling stays above threshold.
check(nameSimilarity("Sequioa Capital", "Sequoia Capital") >= DUP_THRESHOLD, "single-typo flagged");

// Clearly different firms are NOT flagged.
check(nameSimilarity("Hustle Fund", "Freestyle Capital") < DUP_THRESHOLD, "different firms not flagged");
check(nameSimilarity("a16z", "Two Sigma Ventures") < DUP_THRESHOLD, "unrelated names not flagged");

// findPossibleDuplicate picks the best candidate at/above threshold, else null.
const candidates = [
  { id: 12, name: "First Round Capital" },
  { id: 5, name: "Hustle Fund" },
  { id: 9, name: "Pelion Venture Partners" },
];
const hit = findPossibleDuplicate("First Round", candidates);
check(hit?.investorId === 12, "findPossibleDuplicate matches First Round Capital");
check(findPossibleDuplicate("Brand New Co Ventures", candidates) === null, "no near-name → null");

console.log(`similarity.test.ts: ${passed} checks passed.`);
