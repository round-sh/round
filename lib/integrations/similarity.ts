import { normalize } from "./match";

/**
 * Investor name-similarity, used to flag a *possible duplicate* when a sync is
 * about to add a brand-new investor the meeting-matcher (lib/integrations/match)
 * didn't match to an existing row. The matcher keys off contact signals (email,
 * domain, person name, firm-in-title); this is the complementary fuzzy *name*
 * check that catches firm-name variants with no shared contact info — the case
 * that otherwise slips through as a duplicate row.
 *
 * Pure and client-safe (no db/fs/node deps) so both the server `buildProposalView`
 * and the sync can import it. Mirrors the merge script's `nameKey`/`editDistance`
 * (scripts/workspace/lib.ts) so the two dedup surfaces agree on what "the same
 * firm" means.
 */

/** Generic firm-name tokens that don't identify a firm (matches the merge script). */
const FIRM_STOPWORDS = new Set([
  "ventures",
  "venture",
  "capital",
  "vc",
  "fund",
  "funds",
  "partners",
  "labs",
  "group",
  "management",
  "holdings",
  "investments",
  "collective",
  "angels",
  "syndicate",
  "the",
  "co",
  "company",
  "llc",
  "lp",
  "inc",
]);

/** Similarity at or above which we flag a possible duplicate (tuned). */
export const DUP_THRESHOLD = 0.8;

export type PossibleDuplicate = { investorId: number; investorName: string; similarity: number };

/** Case/punctuation/stopword-insensitive key: "First Round Capital" → "first round". */
export function nameKey(name: string): string {
  return normalize(name)
    .split(" ")
    .filter((t) => t && !FIRM_STOPWORDS.has(t))
    .join(" ")
    .trim();
}

function tokenSet(key: string): Set<string> {
  return new Set(key.split(" ").filter(Boolean));
}

/** Jaccard overlap of two token sets, so word order / reordering doesn't matter. */
function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/**
 * Optimal string alignment distance — Levenshtein plus a unit cost for adjacent
 * transpositions, so a data-entry typo like "Sequioa"↔"Sequoia" is one edit, not
 * two. (The merge script uses plain Levenshtein; this is a strict refinement.)
 */
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[a.length][b.length];
}

/** Edit-distance similarity in [0,1] (1 = identical), so typos still score high. */
function editRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  return maxLen === 0 ? 0 : 1 - editDistance(a, b) / maxLen;
}

/** First-letter acronym of a normalized name's tokens: "first round capital" → "frc". */
function acronym(norm: string): string {
  return norm
    .split(" ")
    .filter(Boolean)
    .map((t) => t[0])
    .join("");
}

/** One side is a single token equal to the other's acronym ("FRC" ↔ "First Round Capital"). */
function isAcronymMatch(a: string, b: string): boolean {
  const ta = normalize(a).split(" ").filter(Boolean);
  const tb = normalize(b).split(" ").filter(Boolean);
  if (ta.length === 1 && ta[0].length >= 2 && tb.length >= 2 && ta[0] === acronym(tb.join(" "))) return true;
  if (tb.length === 1 && tb[0].length >= 2 && ta.length >= 2 && tb[0] === acronym(ta.join(" "))) return true;
  return false;
}

/**
 * Name similarity in [0,1]: 1.0 on stopword-insensitive key equality, ~0.9 on an
 * acronym match, otherwise the stronger of token-overlap (reordering) and
 * edit-ratio (typos / suffix changes).
 */
export function nameSimilarity(a: string, b: string): number {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  if (isAcronymMatch(a, b)) return 0.9;
  return Math.max(jaccard(tokenSet(ka), tokenSet(kb)), editRatio(ka, kb));
}

/**
 * The most-similar existing investor at or above `threshold`, or null. Called
 * only after the matcher found no ≥0.7 contact match, so any near-name here is a
 * genuine duplicate suspect worth flagging for the founder.
 */
export function findPossibleDuplicate(
  name: string,
  candidates: { id: number; name: string }[],
  threshold = DUP_THRESHOLD,
): PossibleDuplicate | null {
  let best: PossibleDuplicate | null = null;
  for (const c of candidates) {
    const similarity = nameSimilarity(name, c.name);
    if (similarity >= threshold && (!best || similarity > best.similarity)) {
      best = { investorId: c.id, investorName: c.name, similarity };
    }
  }
  return best;
}
