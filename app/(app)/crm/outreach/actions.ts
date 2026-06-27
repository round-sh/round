"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { nowIso } from "@/lib/format";
import { agentActions, investors, outreachDrafts } from "@/db/schema";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { generateOutreachEmail, type OutreachKind } from "@/lib/ai/outreach-email";
import {
  applyProposal,
  createProposal,
  rejectProposal,
  updateProposalPayload,
} from "@/lib/agent/proposals";
import { localIso } from "@/lib/crm/dates";
import { gatherOutreachContext } from "@/lib/crm/outreach-context";
import { type AgentAsk } from "@/lib/crm/stages";
import { writeInvestorProfile } from "@/lib/markdown/sync";
import { commitWorkspace } from "@/lib/workspace/git";
import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * Founder-facing actions for the Outreach worklist. Delegating a draft stays a
 * proposal (the agent writes the content, the founder reviews it here); approve /
 * dismiss go through the same applyProposal / rejectProposal path every other
 * surface uses, so the propose→approve→apply→log loop is untouched. Marking a
 * draft sent is a founder-direct mutation that ALSO advances the investor's
 * pipeline state — so sending an email never silently drifts from the funnel.
 *
 * Each mutation mirrors tasks/actions.ts: DB write → git snapshot → revalidate.
 */

export type ActionResult = { ok: boolean; error?: string; id?: number };

// Outreach changes touch the pipeline (status advance), the approvals queue
// (proposal lifecycle), and the worklist itself.
const OUTREACH_PATHS = ["/crm/outreach", "/crm/pipeline", "/agent/approvals", "/overview"];

function revalidateOutreach() {
  for (const p of OUTREACH_PATHS) revalidatePath(p);
}

async function snapshot(message: string) {
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, message);
}

/**
 * The status an investor advances to once an email goes out. Early-funnel
 * investors move to "Outreach sent"; anyone already engaged keeps their stage
 * (sending another email doesn't un-advance a Replied / Met / Diligence line).
 */
function statusAfterSend(current: string): string {
  if (current === "Not started" || current === "Warm path building") return "Outreach sent";
  return current;
}

/**
 * Delegate a draft to the agent. A `diligence-prep` ask is a task; the intro /
 * follow-up asks are real emails — we call the model HERE (at propose time) so
 * the founder reviews an actual drafted email in the queue, not an empty stub.
 * The generated subject/body ride in the proposal payload, so applying it just
 * writes the already-reviewed draft (the propose→approve→apply loop is untouched).
 */
export async function createOutreachProposal(
  investorId: number,
  ask: AgentAsk,
  recipientContactId?: number,
): Promise<ActionResult> {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };

  if (ask === "diligence-prep") {
    createProposal({
      kind: "tasks.add",
      summary: `Prep data room for ${inv.name}`,
      payload: { task: { text: `Prep data room for ${inv.name}`, investorId } },
    });
    revalidateOutreach();
    return { ok: true };
  }

  // intro / follow-up → draft a real email with the model.
  if (!hasAnthropicKey()) {
    return {
      ok: false,
      error: "ANTHROPIC_API_KEY is not set — add it to .env.local to draft emails with your agent.",
    };
  }

  const kind: OutreachKind = ask === "intro" ? "intro-request" : "follow-up";
  const summary =
    kind === "intro-request" ? `Draft intro to ${inv.name}` : `Draft follow-up to ${inv.name}`;

  // Gather the founder-voice context once (prior meetings, objections, recent
  // signals, company docs, round) and the display manifest the review card shows.
  const gathered = gatherOutreachContext(investorId, kind, undefined, undefined, recipientContactId);
  if (!gathered) return { ok: false, error: `Investor #${investorId} not found.` };

  let email;
  try {
    email = await generateOutreachEmail(gathered.investor, gathered.ctx);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!email) {
    return { ok: false, error: "The agent returned an empty draft — try again." };
  }

  createProposal({
    kind: "outreach.draft",
    summary,
    payload: {
      draft: {
        investorId,
        kind,
        subject: email.subject,
        body: email.body,
        context: gathered.manifest,
        recipientContactId: recipientContactId ?? null,
      },
    },
  });
  revalidateOutreach();
  return { ok: true };
}

/**
 * Read a pending `outreach.draft` proposal and return its parsed `draft` payload.
 * Used by the edit / regenerate actions, which rewrite that payload in place
 * (the proposal stays pending until the founder approves it).
 */
function readDraftProposal(
  id: number,
): { ok: true; payload: Record<string, unknown>; draft: Record<string, unknown> } | { ok: false; error: string } {
  const row = db.select().from(agentActions).where(eq(agentActions.id, id)).get();
  if (!row) return { ok: false, error: `Proposal #${id} not found.` };
  if (row.kind !== "outreach.draft") return { ok: false, error: "Not an outreach draft." };
  if (row.status !== "pending") return { ok: false, error: "This draft is no longer pending review." };
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Draft payload is unreadable." };
  }
  const draft = (payload.draft as Record<string, unknown>) ?? {};
  return { ok: true, payload, draft };
}

/**
 * Edit a pending agent draft in place — the founder's tweaks to subject/body
 * before they approve. Rewrites the proposal payload (still pending), so approve
 * → apply writes exactly what's on screen.
 */
export async function saveProposalDraftEdit(
  id: number,
  patch: { subject?: string; body?: string },
): Promise<ActionResult> {
  const read = readDraftProposal(id);
  if (!read.ok) return read;

  const subject =
    patch.subject !== undefined ? patch.subject.trim() : ((read.draft.subject as string) ?? "").trim();
  const body = patch.body !== undefined ? patch.body.trim() : ((read.draft.body as string) ?? "").trim();
  if (!subject && !body) return { ok: false, error: "An email needs a subject or a body." };

  const payload = { ...read.payload, draft: { ...read.draft, subject: subject || null, body: body || null } };
  try {
    updateProposalPayload(id, payload);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateOutreach();
  return { ok: true };
}

/**
 * Regenerate a pending agent draft — re-gather the latest context and call the
 * model again, optionally steered by a founder instruction ("shorter", "lead
 * with the pilot"). Rewrites the pending payload with the fresh subject/body and
 * a refreshed context manifest.
 */
export async function regenerateOutreachDraft(
  id: number,
  instruction?: string,
): Promise<ActionResult> {
  if (!hasAnthropicKey()) {
    return {
      ok: false,
      error: "ANTHROPIC_API_KEY is not set — add it to .env.local to regenerate with your agent.",
    };
  }

  const read = readDraftProposal(id);
  if (!read.ok) return read;

  const investorId = read.draft.investorId as number | undefined;
  if (investorId == null) return { ok: false, error: "This draft isn't tied to an investor." };
  const kind = (read.draft.kind as OutreachKind) ?? "intro-request";
  const steer = instruction?.trim() || undefined;
  const recipientContactId = (read.draft.recipientContactId as number | null) ?? undefined;

  const gathered = gatherOutreachContext(investorId, kind, steer, undefined, recipientContactId);
  if (!gathered) return { ok: false, error: `Investor #${investorId} not found.` };

  let email;
  try {
    email = await generateOutreachEmail(gathered.investor, gathered.ctx);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!email) return { ok: false, error: "The agent returned an empty draft — try again." };

  const payload = {
    ...read.payload,
    draft: {
      ...read.draft,
      subject: email.subject,
      body: email.body,
      context: gathered.manifest,
      recipientContactId: recipientContactId ?? null,
      lastInstruction: steer ?? null,
    },
  };
  try {
    updateProposalPayload(id, payload);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateOutreach();
  return { ok: true };
}

/** Approve an agent-drafted email — apply the proposal (writes the draft row). */
export async function approveOutreachDraft(id: number): Promise<ActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateOutreach();
  return { ok: true };
}

/** Dismiss a pending agent draft proposal — discard it (no draft is written). */
export async function dismissOutreachDraft(id: number): Promise<ActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateOutreach();
  return { ok: true };
}

/** Edit a saved draft's subject / body in place (founder review tweaks). */
export async function saveDraftEdit(
  draftId: number,
  patch: { subject?: string; body?: string },
): Promise<ActionResult> {
  const existing = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draftId)).get();
  if (!existing) return { ok: false, error: `Draft #${draftId} not found.` };

  const next: Record<string, unknown> = { updatedAt: nowIso() };
  if (patch.subject !== undefined) next.subject = patch.subject.trim() || null;
  if (patch.body !== undefined) next.body = patch.body.trim() || null;
  if (Object.keys(next).length === 1) return { ok: true };

  db.update(outreachDrafts).set(next).where(eq(outreachDrafts.id, draftId)).run();
  await snapshot(`Outreach: edited draft #${draftId}`);
  revalidateOutreach();
  return { ok: true };
}

/**
 * Mark a draft sent: stamp it, refresh the investor's lastContactAt, and advance
 * their pipeline status — so an email going out keeps the funnel truthful.
 */
export async function markDraftSent(draftId: number): Promise<ActionResult> {
  const draft = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draftId)).get();
  if (!draft) return { ok: false, error: `Draft #${draftId} not found.` };

  const today = localIso(new Date());
  db.update(outreachDrafts)
    .set({ status: "sent", updatedAt: nowIso() })
    .where(eq(outreachDrafts.id, draftId))
    .run();

  let investorName = "investor";
  if (draft.investorId != null) {
    const inv = db.select().from(investors).where(eq(investors.id, draft.investorId)).get();
    if (inv) {
      investorName = inv.name;
      db.update(investors)
        .set({ lastContactAt: today, status: statusAfterSend(inv.status), updatedAt: nowIso() })
        .where(eq(investors.id, inv.id))
        .run();
      // Mirror the advanced status to the investor's markdown profile.
      try {
        const fresh = db.select().from(investors).where(eq(investors.id, inv.id)).get();
        if (fresh) writeInvestorProfile(fresh);
      } catch {
        /* best-effort mirror */
      }
    }
  }

  await snapshot(`Outreach: marked draft to ${investorName} sent`);
  revalidateOutreach();
  return { ok: true };
}
