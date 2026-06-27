"use server";

import { revalidatePath } from "next/cache";

import { applyProposal, rejectProposal } from "@/lib/agent/proposals";

/** Approve a pending proposal: run the real mutation and mark it applied. */
export async function approveProposal(id: number) {
  await applyProposal(id);
  revalidatePath("/agent/approvals");
}

/**
 * Approve a `files.patch` proposal, writing only the founder-accepted hunks to
 * disk. `acceptedHunkIndices` is the per-hunk choice resolved in the browser; the
 * server re-derives the merged file from the stored payload (source of truth).
 */
export async function approveFilePatch(id: number, acceptedHunkIndices: number[]) {
  await applyProposal(id, { acceptedHunkIndices });
  revalidatePath("/agent/approvals");
  revalidatePath("/files");
  revalidatePath("/", "layout");
}

/** Reject a pending proposal: discard it without touching the live tables. */
export async function discardProposal(id: number) {
  rejectProposal(id);
  revalidatePath("/agent/approvals");
}

/** Per-id outcome of a {@link batchApprove} run. */
export type BatchApproveResult = { id: number; ok: boolean; error?: string };

/**
 * Approve several proposals in one pass: apply each, collecting per-id ok/error
 * so one bad proposal never aborts the rest, then revalidate once. Backs the
 * queue's batch bar — irreversible kinds are gated behind an explicit confirm on
 * the client, so this never silently applies a round.* / spend.* change.
 */
export async function batchApprove(ids: number[]): Promise<BatchApproveResult[]> {
  const results: BatchApproveResult[] = [];
  for (const id of ids) {
    try {
      await applyProposal(id);
      results.push({ id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  revalidatePath("/agent/approvals");
  revalidatePath("/", "layout");
  return results;
}
