import { parseDbDate } from "../../crm/dates";
import { isIrreversibleKind } from "../proposal-payloads";
import { getHandler } from "./registry";
import type { ProposalRow } from "./queue";
import type { ProposalView } from "./types";

/**
 * Pure, fully serializable mappers from a stored proposal row to the typed view
 * the approvals page renders, and to the row a proposal targets (so the board /
 * sheet can route it). All kind-specific knowledge lives in the registry's
 * handlers; this file has no kind-switch — it just asks each handler for its
 * label, provenance, changes, impact, and touched row. Nothing but
 * strings/numbers/bools crosses the server→client boundary.
 */

/** Best-effort relative-ish date label for a stored ISO/SQLite timestamp. */
function whenLabel(createdAt: string): string {
  const d = parseDbDate(createdAt);
  if (!d) return createdAt;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Map a stored proposal row to its typed, serializable approvals-card view. */
export function buildProposalView(row: ProposalRow): ProposalView {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    /* leave empty — fallback renderers handle a missing payload */
  }

  const handler = getHandler(row.kind);
  const proposedAt = parseDbDate(row.createdAt);
  const touchedAt = parseDbDate(handler?.touchedUpdatedAt?.(payload) ?? null);
  // `createdAt` is second-precision (CURRENT_TIMESTAMP) while a touched row's
  // updatedAt is millisecond ISO, so require >1s of separation before calling
  // it drift — otherwise a row touched in the same second reads as "changed".
  const drift = Boolean(
    proposedAt && touchedAt && touchedAt.getTime() - proposedAt.getTime() > 1000,
  );

  return {
    id: row.id,
    kind: row.kind,
    kindLabel: handler?.label ?? row.kind,
    summary: row.summary,
    // One source of truth for reversibility: the stored flag AND the kind policy.
    // round./spend./returns./growth. moves rewrite the model document, so they
    // stay gated behind an explicit confirm everywhere.
    reversible: row.reversible && !isIrreversibleKind(row.kind),
    createdAt: row.createdAt,
    createdAtLabel: whenLabel(row.createdAt),
    provenance: handler?.provenance?.(payload) ?? null,
    drift,
    duplicateOf: handler?.duplicateOf?.(payload),
    changes: handler?.changes?.(payload) ?? [],
    impact: handler?.impact?.(payload),
    payload: row.payload,
  };
}

/**
 * The investor a proposal touches (null for non-investor kinds). Used by the
 * pipeline board to badge cards and the investor sheet to list pending work.
 */
export function payloadInvestorId(kind: string, payload: Record<string, unknown>): number | null {
  return getHandler(kind)?.investorId?.(payload) ?? null;
}

/** The task a `tasks.*` proposal targets (null otherwise). */
export function payloadTaskId(kind: string, payload: Record<string, unknown>): number | null {
  return getHandler(kind)?.taskId?.(payload) ?? null;
}

/** The round a `round.*` proposal targets (null otherwise). */
export function payloadRoundId(kind: string, payload: Record<string, unknown>): number | null {
  return getHandler(kind)?.roundId?.(payload) ?? null;
}
