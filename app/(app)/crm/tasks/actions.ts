"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { nowIso } from "@/lib/format";
import { tasks } from "@/db/schema";
import { applyProposal, rejectProposal } from "@/lib/agent/proposals";
import { commitWorkspace } from "@/lib/workspace/git";
import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * Founder-direct task mutations for the Tasks board. Like the pipeline actions,
 * the founder's own click IS the approval, so these write immediately, then
 * mirror the standard sequence: DB write → git snapshot → revalidate. Tasks
 * aren't mirrored to a markdown profile, so there's no profile sync step.
 *
 * Status semantics match the CLI's `tasks done`: status flips open ⇄ done and
 * `doneAt` is stamped/cleared in lockstep. `canceled` is the archive state —
 * hidden from the board but kept for audit + undo (canceledAt mirrors doneAt).
 */

export type ActionResult = { ok: boolean; error?: string; id?: number };

// The overdue-task badges on these surfaces read the same `tasks` rows.
const TASK_PATHS = ["/crm/tasks", "/crm/pipeline", "/overview"];

function revalidateTasks() {
  for (const p of TASK_PATHS) revalidatePath(p);
}

async function snapshot(message: string) {
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, message);
}

/** Create a task. The founder's click is the approval, so it applies directly. */
export async function createTask(input: {
  text: string;
  investorId?: number | null;
  meetingId?: number | null;
  dueAt?: string | null;
  notes?: string | null;
}): Promise<ActionResult> {
  const text = input.text.trim();
  if (!text) return { ok: false, error: "Task text is required." };
  const [created] = db
    .insert(tasks)
    .values({
      text,
      investorId: input.investorId ?? null,
      meetingId: input.meetingId ?? null,
      dueAt: input.dueAt || null,
      notes: input.notes?.trim() || null,
    })
    .returning({ id: tasks.id })
    .all();
  await snapshot(`Tasks: added #${created.id}`);
  revalidateTasks();
  return { ok: true, id: created.id };
}

/** Patch a task's text / due date / linked investor / notes. */
export async function updateTask(
  id: number,
  patch: { text?: string; dueAt?: string | null; investorId?: number | null; notes?: string | null },
): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };

  const next: Record<string, unknown> = { updatedAt: nowIso() };
  if (patch.text !== undefined) {
    const text = patch.text.trim();
    if (!text) return { ok: false, error: "Task text can't be empty." };
    next.text = text;
  }
  if (patch.dueAt !== undefined) next.dueAt = patch.dueAt || null;
  if (patch.investorId !== undefined) next.investorId = patch.investorId ?? null;
  if (patch.notes !== undefined) next.notes = patch.notes?.trim() || null;

  // Nothing but the timestamp would change → skip the write + snapshot.
  if (Object.keys(next).length === 1) return { ok: true };

  db.update(tasks).set(next).where(eq(tasks.id, id)).run();
  await snapshot(`Tasks: edited #${id}`);
  revalidateTasks();
  return { ok: true };
}

/** Reschedule a task — thin wrapper over update with a clearer snapshot note. */
export async function rescheduleTask(id: number, dueAt: string | null): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  db.update(tasks)
    .set({ dueAt: dueAt || null, updatedAt: nowIso() })
    .where(eq(tasks.id, id))
    .run();
  await snapshot(`Tasks: rescheduled #${id}${dueAt ? ` → ${dueAt.slice(0, 10)}` : " → no date"}`);
  revalidateTasks();
  return { ok: true };
}

/** Toggle the founder's manual force-to-top pin. */
export async function setTaskPinned(id: number, pinned: boolean): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  db.update(tasks).set({ pinned, updatedAt: nowIso() }).where(eq(tasks.id, id)).run();
  await snapshot(`Tasks: ${pinned ? "pinned" : "unpinned"} #${id}`);
  revalidateTasks();
  return { ok: true };
}

/** Check a task off — mark done and stamp the completion time. */
export async function completeTask(id: number): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  const now = nowIso();
  db.update(tasks).set({ status: "done", doneAt: now, updatedAt: now }).where(eq(tasks.id, id)).run();
  await snapshot(`Tasks: completed #${id}`);
  revalidateTasks();
  return { ok: true };
}

/** Reopen a completed task — back to open, clear the completion time. */
export async function reopenTask(id: number): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  db.update(tasks).set({ status: "open", doneAt: null, updatedAt: nowIso() }).where(eq(tasks.id, id)).run();
  await snapshot(`Tasks: reopened #${id}`);
  revalidateTasks();
  return { ok: true };
}

/** Archive a task — hidden from the board, kept for audit + undo. */
export async function cancelTask(id: number): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  const now = nowIso();
  db.update(tasks)
    .set({ status: "canceled", canceledAt: now, updatedAt: now })
    .where(eq(tasks.id, id))
    .run();
  await snapshot(`Tasks: canceled #${id}`);
  revalidateTasks();
  return { ok: true };
}

// ─── Agent proposal review, inline on the Tasks board ────────────────────────
//
// Pending `tasks.*` proposals from the propose→approve→apply→log loop surface
// in the board's "Proposed by your agent" lane. Approve runs the same
// applyProposal path the pipeline approves through; Dismiss discards the
// pending row. Both return { ok, error? } so they drop into useProposalAction.

/** Approve a pending task proposal — apply it, then revalidate the board. */
export async function approveTaskProposal(id: number): Promise<ActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateTasks();
  return { ok: true };
}

/** Dismiss a pending task proposal — discard it, then revalidate the board. */
export async function dismissTaskProposal(id: number): Promise<ActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidateTasks();
  return { ok: true };
}

/** Restore a canceled task — back to open, clear the cancellation stamp (undo). */
export async function restoreTask(id: number): Promise<ActionResult> {
  const existing = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!existing) return { ok: false, error: `Task #${id} not found.` };
  db.update(tasks)
    .set({ status: "open", canceledAt: null, updatedAt: nowIso() })
    .where(eq(tasks.id, id))
    .run();
  await snapshot(`Tasks: restored #${id}`);
  revalidateTasks();
  return { ok: true };
}
