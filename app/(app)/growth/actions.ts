"use server";

import { revalidatePath } from "next/cache";

import { applyProposal, rejectProposal } from "@/lib/agent/proposals";

export type GrowthActionResult = { ok: boolean; error?: string };

/**
 * Approve a pending `growth.*` proposal — the agent's revenue-model critique.
 * `applyProposal` writes the patch through the active scenario document, so we
 * revalidate Growth plus the Round layout (it reads the same scenario).
 */
export async function approveGrowthProposal(id: number): Promise<GrowthActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/growth");
  revalidatePath("/round", "layout");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/** Dismiss a pending `growth.*` proposal without applying it. */
export async function dismissGrowthProposal(id: number): Promise<GrowthActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/growth");
  revalidatePath("/agent/approvals");
  return { ok: true };
}
