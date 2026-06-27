/**
 * Deterministic investor signals — the app (not the LLM) owns "who's rotting,
 * who's owed a follow-up". Client-safe: no node imports, so the server page, the
 * investors table, and the Today rail all read the same rules and can never
 * desync. The single source of the 10-day quiet threshold lives here; the Tasks
 * suggestion engine re-exports it from this module.
 */

import { parseDbDate, taskBucket } from "./dates";
import { ENGAGED_STATUSES } from "./stages";

/**
 * Days quiet before an investor reads as drifting. Owned here; re-exported by
 * task-suggestions so the list, the rail, and the suggestions engine share one
 * number. Early-stage rows surface this as "quiet" (truthful), not "overdue".
 */
export const STALE_DAYS = 10;
/** Below this, a touched-recently row reads as "warming", not yet stale. */
const WARMING_DAYS = 5;

/** Whole days between two instants (floored). */
function daysBetween(a: Date, b: Date): number {
  return Math.floor((a.getTime() - b.getTime()) / 86_400_000);
}

/**
 * Days since last logged contact, or null when nothing's logged yet. A future
 * timestamp clamps to 0 (no negative ages).
 */
export function daysQuiet(lastContactAt: string | null | undefined, now: Date): number | null {
  const last = parseDbDate(lastContactAt);
  if (!last) return null;
  return Math.max(0, daysBetween(now, last));
}

/** Last-touch freshness lane for the row's age dot. */
export type AgeDot = "fresh" | "warming" | "stale" | "untouched";
/** Whether the row's queued next action is owed today / overdue. */
export type DueState = "overdue" | "due" | "none";

export type InvestorSignalInput = {
  lastContactAt: string | null;
  nextActionDueAt: string | null;
  nextAction: string | null;
};

export type InvestorSignalState = {
  ageDot: AgeDot;
  daysQuiet: number | null;
  dueState: DueState;
  /** A row engaged enough to owe a next step, but with none set. */
  needsNextAction: boolean;
};

/**
 * Deterministic signal state for one investor row. `ageDot` colors the
 * last-touch dot; `dueState` flags a queued action owed today/overdue;
 * `needsNextAction` flags an active row with no next step set.
 */
export function investorSignalState(
  row: InvestorSignalInput & { status: string },
  now: Date,
): InvestorSignalState {
  const quiet = daysQuiet(row.lastContactAt, now);

  let ageDot: AgeDot;
  if (quiet == null) ageDot = "untouched";
  else if (quiet >= STALE_DAYS) ageDot = "stale";
  else if (quiet >= WARMING_DAYS) ageDot = "warming";
  else ageDot = "fresh";

  const bucket = taskBucket(row.nextActionDueAt, now);
  const dueState: DueState =
    bucket === "overdue" ? "overdue" : bucket === "today" ? "due" : "none";

  // "Needs a next step" uses the same engaged-funnel definition the pipeline's
  // noNextStep flag does (ENGAGED_STATUSES, minus closed-won Committed), so the
  // investors list and the board never nag a different set of investors.
  const owesNextAction = ENGAGED_STATUSES.has(row.status) && row.status !== "Committed";
  const needsNextAction = owesNextAction && !row.nextAction?.trim() && !row.nextActionDueAt;

  return { ageDot, daysQuiet: quiet, dueState, needsNextAction };
}

/** Tailwind dot color per freshness lane (semantic tokens, no hardcoded hex). */
export const AGE_DOT_CLASS: Record<AgeDot, string> = {
  fresh: "bg-emerald-500",
  warming: "bg-amber-500",
  stale: "bg-rose-500",
  untouched: "bg-muted-foreground/30",
};

/** Human title for the age dot, e.g. "Last touch 12d ago". */
export function ageDotTitle(quiet: number | null): string {
  if (quiet == null) return "No contact logged yet";
  if (quiet === 0) return "Last touch today";
  return `Last touch ${quiet}d ago`;
}
