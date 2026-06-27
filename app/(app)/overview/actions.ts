"use server";

import { revalidatePath } from "next/cache";

import { applyProposal, rejectProposal } from "@/lib/agent/proposals";

/** The result shape the overview's agent strip expects (useProposalAction). */
export type OverviewProposalResult = { ok: boolean; error?: string };

/**
 * Approve a pending proposal from the overview's "Agent is waiting on you" band.
 * Wraps the same applyProposal core the approvals queue uses, returning an
 * ok/error result so the inline AgentProposalBanner can surface a failure in
 * place, and revalidating the overview plus the approvals queue it mirrors.
 */
export async function approveOverviewProposal(id: number): Promise<OverviewProposalResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/overview");
  revalidatePath("/agent/approvals");
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Dismiss a pending proposal from the overview band without applying it. */
export async function discardOverviewProposal(id: number): Promise<OverviewProposalResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/overview");
  revalidatePath("/agent/approvals");
  return { ok: true };
}
