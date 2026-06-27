import type { Founder, RoundModel } from "./types";

/**
 * Pure cap-table edit math — share-count derivations used by the editing UI,
 * kept out of the pages so they stay testable and consistent with the engine.
 */

/**
 * Force a founder to an exact ownership % today by trading shares with the
 * unallocated pool. The total share count stays fixed, so the typed % sticks
 * and every other holder's % is untouched — sequential edits (75%, then 15%)
 * land exactly where typed instead of chasing a moving total.
 *
 * If the pool can't cover an increase it floors at 0 and the remainder
 * back-solves by growing the total (`shares = p·others / (1 − p)`); other
 * holders dilute, which is unavoidable once the pool is empty.
 */
export function forceFounderPct(
  founders: Founder[],
  target: Founder,
  pct: number,
  poolShares: number,
): { founders: Founder[]; poolShares: number } {
  const p = Math.min(Math.max(pct, 0), 0.999);
  const others = founders.reduce((sum, f) => (f === target ? sum : sum + f.shares), 0);
  const total = others + target.shares + poolShares;
  let shares = Math.round(p * total);
  let pool = total - others - shares;
  if (pool < 0) {
    pool = 0;
    shares = Math.round((p * others) / (1 - p));
  }
  return {
    founders: founders.map((f) => (f === target ? { ...f, shares } : f)),
    poolShares: pool,
  };
}

/**
 * Share count the unallocated pool must hold for it to equal `targetFrac` of the
 * cap at the final stage. Every other holder's final share count is treated as
 * fixed, so growing the pool grows the total — solving `pool / (others + pool) =
 * targetFrac` gives `pool = targetFrac·others / (1 − targetFrac)`.
 *
 * One shared definition for the "refresh the pool to N%" math so an agent
 * proposal and any future auto-refresh land on the same number as the UI.
 * Returns a rounded, non-negative share count; clamps an absurd target to 0.
 */
export function poolRefreshTarget(model: RoundModel, targetFrac: number): number {
  const finalIdx = Math.max(0, model.stages.length - 1);
  const pool = model.holders.find((h) => h.kind === "pool");
  const total = model.totals[finalIdx] || 0;
  const currentPool = pool?.shares[finalIdx] ?? 0;
  const others = Math.max(0, total - currentPool);
  // A target ≤ 0% or ≥ 100% is degenerate (the latter would divide by ~0 and
  // blow up), so an absurd target collapses to 0 per the contract above.
  if (targetFrac <= 0 || targetFrac >= 1 || others <= 0) return 0;
  return Math.round((targetFrac * others) / (1 - targetFrac));
}

/** Give every founder equal shares (the mean of current totals); pool untouched. */
export function splitFoundersEvenly(founders: Founder[]): Founder[] {
  if (founders.length === 0) return founders;
  const each = Math.round(founders.reduce((s, f) => s + f.shares, 0) / founders.length);
  return founders.map((f) => ({ ...f, shares: each }));
}
