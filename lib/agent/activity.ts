import { db } from "../../db";
import { agentActions } from "../../db/schema";
import { readAgentLog } from "./log";

/**
 * Per-kind activity rollup — the audit truth behind every skill row. The data
 * already exists: `agent_actions` rows carry `kind` + `status` + `createdAt` +
 * `appliedAt`, and `.round/agent-log.jsonl` mirrors every proposed/applied/
 * rejected event. We aggregate it by proposal KIND so a skill's declared
 * `proposes` list can be joined to real history (last run, applied/rejected/
 * pending tally) without any new tables — pure read.
 *
 * NOTE on attribution: a kind can be emitted by more than one skill (debrief and
 * outreach both propose `outreach.draft`), so these counts are "proposals of
 * kinds this skill emits", not a hard per-skill attribution. Surfaced advisory.
 */
export type KindActivity = {
  proposed: number;
  applied: number;
  rejected: number;
  pending: number;
  lastProposedAt: string | null;
  lastAppliedAt: string | null;
};

/** Fresh zeroed bucket for one kind. */
function emptyActivity(): KindActivity {
  return {
    proposed: 0,
    applied: 0,
    rejected: 0,
    pending: 0,
    lastProposedAt: null,
    lastAppliedAt: null,
  };
}

/** Keep the larger ISO timestamp, tolerating nulls on either side. */
function maxIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/**
 * Aggregate `agent_actions` into a `{ kind → KindActivity }` map. `proposed`
 * counts every row that ever existed for the kind (the agent proposed it);
 * `applied`/`rejected`/`pending` split by current status. `approved` rows (queued
 * but not yet applied) fold into `pending` for the founder's purposes.
 */
export function skillActivityByKind(): Record<string, KindActivity> {
  const out: Record<string, KindActivity> = {};

  let rows: { kind: string; status: string; createdAt: string; appliedAt: string | null }[];
  try {
    rows = db
      .select({
        kind: agentActions.kind,
        status: agentActions.status,
        createdAt: agentActions.createdAt,
        appliedAt: agentActions.appliedAt,
      })
      .from(agentActions)
      .all();
  } catch {
    return activityFromLog(); // DB unreadable → fall back to the JSONL audit trail
  }

  for (const row of rows) {
    const a = (out[row.kind] ??= emptyActivity());
    a.proposed += 1;
    if (row.status === "applied") {
      a.applied += 1;
      a.lastAppliedAt = maxIso(a.lastAppliedAt, row.appliedAt);
    } else if (row.status === "rejected") {
      a.rejected += 1;
    } else {
      a.pending += 1; // pending | approved
    }
    a.lastProposedAt = maxIso(a.lastProposedAt, row.createdAt);
  }

  return out;
}

/**
 * Fallback aggregation from `.round/agent-log.jsonl` when the DB can't be read.
 * The log carries one line per status transition (proposed/applied/rejected), so
 * we count distinct lifecycle by kind: `proposed` lines drive the proposed total
 * and last-proposed; `applied`/`rejected` drive their tallies; `pending` is the
 * residual (proposed minus the resolved ones, floored at zero).
 */
function activityFromLog(): Record<string, KindActivity> {
  const out: Record<string, KindActivity> = {};
  // Read the whole log (high cap) so the rollup isn't truncated to the timeline's
  // default page — this is a count, not a feed.
  for (const e of readAgentLog(100_000)) {
    const a = (out[e.kind] ??= emptyActivity());
    if (e.status === "proposed") {
      a.proposed += 1;
      a.lastProposedAt = maxIso(a.lastProposedAt, e.ts);
    } else if (e.status === "applied") {
      a.applied += 1;
      a.lastAppliedAt = maxIso(a.lastAppliedAt, e.ts);
    } else if (e.status === "rejected") {
      a.rejected += 1;
    }
  }
  for (const a of Object.values(out)) {
    a.pending = Math.max(0, a.proposed - a.applied - a.rejected);
  }
  return out;
}
