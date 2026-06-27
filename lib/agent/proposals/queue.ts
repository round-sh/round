import { and, eq } from "drizzle-orm";

import { db } from "../../../db";
import { agentActions } from "../../../db/schema";
import { appendAgentLog } from "../log";
import { commitWorkspace } from "../../workspace/git";
import { workspaceRoot } from "../../workspace/paths";
import { dispatch, getHandler } from "./registry";
import { nowIso } from "./shared";
import type { ApplyOverrides, FilesPatchPayload } from "./types";

/**
 * Propose / approve core for the agent approval queue. Every mutation the agent
 * wants to make is first written as a `pending` row in `agent_actions` (carrying
 * its JSON payload) and mirrored to the agent log as `proposed`. Nothing touches
 * the live tables until `applyProposal` dispatches to the kind's handler — the
 * founder stays in the loop. Dedup is generic: a kind whose handler declares a
 * `dedupeKey` collapses identical pending proposals; one declaring `skipIfExists`
 * short-circuits when the thing already exists live.
 */

type ProposalInput = {
  kind: string;
  summary: string;
  payload: unknown;
  filesChanged?: string[];
  reversible?: boolean;
};

/**
 * Find an existing proposal id this one should collapse into, per the kind's
 * dedup hooks — a sentinel from `skipIfExists` (already live) or a matching
 * pending row by `dedupeKey`. Null when nothing matches (proceed to insert).
 */
function findDuplicate(kind: string, payload: unknown): number | null {
  const handler = getHandler(kind);
  if (!handler) return null;

  const existing = handler.skipIfExists?.(payload);
  if (typeof existing === "number") return existing;

  const key = handler.dedupeKey?.(payload);
  if (key == null) return null;

  const pending = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, kind), eq(agentActions.status, "pending")))
    .all();
  for (const row of pending) {
    try {
      const rowKey = handler.dedupeKey?.(JSON.parse(row.payload));
      if (rowKey != null && rowKey === key) return row.id;
    } catch {
      /* ignore unparseable rows */
    }
  }
  return null;
}

/**
 * Insert a `pending` proposal and log it as `proposed`. Returns the new
 * agent_actions id (or an existing/sentinel id when the kind dedupes it).
 */
export function createProposal({
  kind,
  summary,
  payload,
  filesChanged,
  reversible = true,
}: ProposalInput): number {
  const duplicate = findDuplicate(kind, payload);
  if (duplicate != null) return duplicate;

  const [created] = db
    .insert(agentActions)
    .values({
      kind,
      summary,
      payload: JSON.stringify(payload),
      filesChanged: filesChanged ? JSON.stringify(filesChanged) : null,
      reversible,
      status: "pending",
    })
    .returning({ id: agentActions.id })
    .all();

  appendAgentLog({ kind, summary, filesChanged, status: "proposed" });
  return created.id;
}

/**
 * Edit a still-pending proposal's payload (and optionally its summary) in place.
 * The founder reviewing an `outreach.draft` can tweak the subject/body or ask the
 * agent to regenerate it — both rewrite the pending payload here. Only `pending`
 * rows may be edited; an applied/rejected proposal is immutable.
 */
export function updateProposalPayload(
  id: number,
  payload: Record<string, unknown>,
  summary?: string,
): void {
  const row = db.select().from(agentActions).where(eq(agentActions.id, id)).get();
  if (!row) throw new Error(`Proposal ${id} not found`);
  if (row.status !== "pending") {
    throw new Error(`Proposal ${id} is ${row.status} — only pending proposals can be edited`);
  }

  const nextSummary = summary ?? row.summary;
  db.update(agentActions)
    .set({ payload: JSON.stringify(payload), summary: nextSummary })
    .where(eq(agentActions.id, id))
    .run();

  appendAgentLog({ kind: row.kind, summary: nextSummary, status: "proposed" });
}

/**
 * Apply a pending proposal: validate + dispatch to the kind's handler, mark the
 * row `applied` with an `appliedAt` stamp + `result` note, log it, and snapshot
 * the workspace's git undo-net (best-effort).
 */
export async function applyProposal(id: number, overrides?: ApplyOverrides): Promise<void> {
  const row = db.select().from(agentActions).where(eq(agentActions.id, id)).get();
  if (!row) throw new Error(`Proposal ${id} not found`);
  if (row.status === "applied") return; // idempotent: already applied

  const payload = JSON.parse(row.payload) as Record<string, unknown>;
  const result = dispatch(row.kind, payload, { overrides });

  db.update(agentActions)
    .set({ status: "applied", appliedAt: nowIso(), result })
    .where(eq(agentActions.id, id))
    .run();

  appendAgentLog({ kind: row.kind, summary: row.summary, status: "applied", result });

  const root = workspaceRoot();
  if (root) {
    const message =
      row.kind === "files.patch"
        ? `Apply agent edit: ${(payload as unknown as FilesPatchPayload).path}`
        : `Apply: ${row.summary}`;
    const commit = await commitWorkspace(root, message);
    if (commit.error) {
      appendAgentLog({
        kind: row.kind,
        summary: `git snapshot failed: ${commit.error}`,
        status: "applied",
      });
    }
  }
}

/** Mark a pending proposal `rejected` (no DB mutation) and log it as `rejected`. */
export function rejectProposal(id: number): void {
  const row = db.select().from(agentActions).where(eq(agentActions.id, id)).get();
  if (!row) throw new Error(`Proposal ${id} not found`);

  db.update(agentActions)
    .set({ status: "rejected", result: "Rejected by reviewer." })
    .where(eq(agentActions.id, id))
    .run();

  appendAgentLog({ kind: row.kind, summary: row.summary, status: "rejected" });
}

/** Pending proposals, newest first (drives the review queue UI / CLI). */
export function listPendingProposals() {
  return db
    .select()
    .from(agentActions)
    .where(eq(agentActions.status, "pending"))
    .all()
    .sort((a, b) => b.id - a.id);
}

/** A pending proposal's row, as `listPendingProposals` returns it. */
export type ProposalRow = ReturnType<typeof listPendingProposals>[number];
