/**
 * Raise-impact scoring for tasks. A task is never just a to-do — it's a move on
 * the raise. The work that touches dollars closest to closing should float to
 * the top, so the board orders tasks by their linked investor's funnel position
 * (weighted by check size / committed amount) rather than by entry order.
 *
 * Client-safe: no node imports — both the server page and the board import this.
 */

import { usdCompact } from "@/lib/format";

/**
 * Impact weight per pipeline status. Later funnel stages (closer to a wire)
 * score higher; parked statuses score at the floor so a passed investor's
 * leftover task never outranks live work. Tuned, not derived from STATUSES
 * order, because "Passed"/"On hold" sit late in that list but are low-impact.
 * (The board's "By stage" *display* order lives in STAGE_LADDER in stages.ts;
 * these weights are deliberately not derived from it.)
 */
const STAGE_IMPACT: Record<string, number> = {
  "Term sheet": 100,
  Committed: 92,
  Diligence: 78,
  Met: 60,
  "Meeting set": 54,
  Replied: 44,
  "Outreach sent": 30,
  "Warm path building": 20,
  "Not started": 12,
  "On hold": 6,
  Passed: 2,
};

/** Floor for tasks with no investor (standalone next-steps). */
const NO_INVESTOR_IMPACT = 8;

/** Pull a leading dollar figure out of free-text check size ("$25k–$100k" → 25000). */
export function parseCheckSize(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.toLowerCase().match(/\$?\s*(\d+(?:\.\d+)?)\s*([km])?/);
  if (!m) return null;
  const mult = m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1;
  return Math.round(Number(m[1]) * mult);
}

/**
 * Score a task for within-lane ordering. Higher = more raise impact. Combines
 * the investor's funnel position with a bounded bump for dollars at stake
 * (committed money preferred over prose check size). Pinned ordering is handled
 * separately by the caller — this is purely the raise signal.
 */
export function taskImpactScore(input: {
  investorStatus: string | null | undefined;
  committedAmount: number | null | undefined;
  checkSize: string | null | undefined;
}): number {
  if (!input.investorStatus) return NO_INVESTOR_IMPACT;
  const stage = STAGE_IMPACT[input.investorStatus] ?? 12;
  const dollars = input.committedAmount ?? parseCheckSize(input.checkSize) ?? 0;
  // Log-scaled, capped dollar nudge (0..~20) so a big check breaks ties within a
  // stage without letting money override funnel position entirely.
  const dollarBump = dollars > 0 ? Math.min(20, Math.log10(dollars) * 3) : 0;
  return stage + dollarBump;
}

/**
 * Short "$2M · Term sheet" impact label for a task's investor context. Null when
 * there's no investor or no stage worth surfacing.
 */
export function impactLabel(input: {
  investorStatus: string | null | undefined;
  committedAmount: number | null | undefined;
  checkSize: string | null | undefined;
}): string | null {
  if (!input.investorStatus) return null;
  const dollars = input.committedAmount ?? parseCheckSize(input.checkSize) ?? 0;
  const money = dollars > 0 ? `${usdCompact(dollars)} · ` : "";
  return `${money}${input.investorStatus}`;
}
