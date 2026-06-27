/**
 * Shared helpers for direct-write workspace scripts (bulk imports/backfills
 * that intentionally bypass the proposals layer).
 */

// backupDb now lives in lib/workspace so the CLI (`round refresh`) can use it
// too; re-exported here so existing scripts keep importing it from ./lib.
export { backupDb } from "../../lib/workspace/backup";

/** Case/punctuation/stopword-insensitive key for matching investor names. */
export function nameKey(name: string): string {
  const STOP = new Set(["ventures", "venture", "capital", "vc", "fund", "funds", "partners"]);
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .join(" ")
    .trim();
}

/** Small Levenshtein for near-miss reporting in dry runs. */
export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}
