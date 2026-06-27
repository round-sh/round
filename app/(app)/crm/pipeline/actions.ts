"use server";

import { revalidatePath } from "next/cache";
import { asc, desc, eq, sql } from "drizzle-orm";

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { db } from "@/db";
import { nowIso } from "@/lib/format";
import {
  communications,
  contacts,
  investors,
  investorSignals,
  meetings,
  objections,
  outreachDrafts,
  pipelineStages,
  roundSources,
  scenarios,
  tasks,
  xPosts,
  type Investor,
} from "@/db/schema";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { hasTwitterKey } from "@/lib/twitter/client";
import { hasExaKey } from "@/lib/signals/exa";
import {
  applyProposal,
  buildProposalView,
  createProposal,
  listPendingProposals,
  payloadInvestorId,
  rejectProposal,
} from "@/lib/agent/proposals";
import { getStageGroups, knownStatuses } from "@/lib/crm/pipeline-stages";
import { STATUSES, type AgentAsk } from "@/lib/crm/stages";
import { activeScenario, liveRaise } from "@/lib/round/raise";
import { findInvestorCheck, plannedCheckFor } from "@/lib/round/link";
import { nextLocalId } from "@/lib/round/serialize";
import { reconcileInvestorCommit, saveScenarioInvestments } from "@/lib/round/sync";
import { writeInvestorProfile } from "@/lib/markdown/sync";
import { commitWorkspace } from "@/lib/workspace/git";
import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * Founder-direct mutations for the pipeline board. Unlike the agent (which may
 * only propose), the founder's own drag/click IS the approval, so these write
 * immediately — but they mirror applyProposal's sequence exactly:
 * DB write → markdown profile sync → git snapshot → revalidate.
 */

export type ActionResult = { ok: boolean; warning?: string; error?: string; message?: string };

const PIPELINE_PATHS = ["/crm/pipeline", "/crm/investors", "/overview"];

function revalidatePipeline(extra: string[] = []) {
  for (const p of [...PIPELINE_PATHS, ...extra]) revalidatePath(p);
}

/** Markdown mirror + git snapshot after an investor row changed. Best-effort. */
async function snapshotInvestor(id: number, message: string): Promise<string | undefined> {
  let warning: string | undefined;
  const row = db.select().from(investors).where(eq(investors.id, id)).get() as Investor | undefined;
  if (row) {
    try {
      writeInvestorProfile(row);
    } catch (err) {
      warning = `Saved, but the markdown profile didn't sync: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, message);
  return warning;
}

/**
 * Add a CRM investor to the active scenario's live raise round as a planned
 * check (the "+ Add to SAFE" card action). Instant, no amount yet — the founder
 * fills in the check size and cap over in Setup. Idempotent: if the investor is
 * already in the round (by link or name), it's left as-is and reported.
 */
export async function addInvestorToSafe(investorId: number): Promise<ActionResult> {
  const investor = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!investor) return { ok: false, error: `Investor #${investorId} not found.` };

  const rows = db.select().from(scenarios).all();
  const input = activeScenario(rows);
  const { round } = liveRaise(input);
  if (!input || !round) {
    return { ok: false, error: "No active round to add a SAFE to — create one in Setup first." };
  }

  const existing = findInvestorCheck(input.investments, round.id, investorId, investor.name);
  if (existing) {
    // Backfill the link if the check was matched by name, then no-op.
    if (existing.investorId == null) {
      saveScenarioInvestments(
        input,
        input.investments.map((inv) => (inv === existing ? { ...inv, investorId } : inv)),
      );
      revalidatePipeline(["/round/setup"]);
    }
    return { ok: true, message: `${investor.name} is already in ${round.name}.` };
  }

  const check = plannedCheckFor(round, investorId, investor.name, nextLocalId(input.investments));
  saveScenarioInvestments(input, [...input.investments, check]);

  const warning = await snapshotInvestor(investorId, `Pipeline: ${investor.name} added to ${round.name}`);
  revalidatePipeline(["/round/setup"]);
  return { ok: true, warning, message: `Added ${investor.name} to ${round.name}.` };
}

/**
 * Move an investor to a new status (kanban drag, Move-to menu, or undo).
 * `commit` carries the extras for landing in/leaving Committed:
 *  - `committedAmount` — value to write (null clears it on undo)
 *  - `roundSourceId` + `roundSourceDelta` — bump a round bucket (negative reverts)
 */
export async function updateInvestorStatus(
  id: number,
  status: string,
  commit?: {
    committedAmount?: number | null;
    roundSourceId?: number | null;
    roundSourceDelta?: number;
  },
): Promise<ActionResult> {
  const groups = getStageGroups();
  const valid = knownStatuses(groups);
  for (const s of STATUSES) valid.add(s);
  if (!valid.has(status)) return { ok: false, error: `Unknown status "${status}".` };

  const existing = db.select().from(investors).where(eq(investors.id, id)).get();
  if (!existing) return { ok: false, error: `Investor #${id} not found.` };

  const patch: Partial<typeof investors.$inferInsert> = { status, updatedAt: nowIso() };
  const hasCommit = commit !== undefined && "committedAmount" in commit;
  if (hasCommit) patch.committedAmount = commit.committedAmount ?? null;
  db.update(investors).set(patch).where(eq(investors.id, id)).run();

  // Committed dollars live in the round model — keep its check in lockstep.
  if (hasCommit) reconcileInvestorCommit(id, existing.name, commit.committedAmount ?? null);

  if (commit?.roundSourceId && commit.roundSourceDelta) {
    const source = db
      .select()
      .from(roundSources)
      .where(eq(roundSources.id, commit.roundSourceId))
      .get();
    if (source) {
      db.update(roundSources)
        .set({ committedAmount: Math.max(0, source.committedAmount + commit.roundSourceDelta) })
        .where(eq(roundSources.id, commit.roundSourceId))
        .run();
    }
  }

  const warning = await snapshotInvestor(id, `Pipeline: ${existing.name} → ${status}`);
  revalidatePipeline(hasCommit ? ["/round/setup"] : []);
  return { ok: true, warning };
}

/** Capture why an investor passed (the drag-to-Passed popover). */
export async function captureObjection(
  investorId: number,
  category: string,
  detail: string,
): Promise<ActionResult> {
  db.insert(objections).values({ investorId, category, detail: detail || null }).run();
  const warning = await snapshotInvestor(investorId, `Pipeline: objection captured (${category})`);
  revalidatePipeline();
  return { ok: true, warning };
}

/** Quick follow-up from the card menu / detail sheet. */
export async function addInvestorTask(
  investorId: number,
  text: string,
  dueAt?: string,
): Promise<ActionResult> {
  if (!text.trim()) return { ok: false, error: "Task text is required." };
  db.insert(tasks).values({ investorId, text: text.trim(), dueAt: dueAt || null }).run();
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, `Pipeline: task added`);
  revalidatePipeline();
  return { ok: true };
}

/** Log a meeting from the detail sheet; refreshes lastContactAt. */
export async function logInvestorMeeting(
  investorId: number,
  meeting: { date?: string; title?: string; summary?: string },
): Promise<ActionResult> {
  db.insert(meetings)
    .values({
      investorId,
      date: meeting.date || null,
      title: meeting.title || null,
      summary: meeting.summary || null,
    })
    .run();
  db.update(investors)
    .set({ lastContactAt: meeting.date || nowIso(), updatedAt: nowIso() })
    .where(eq(investors.id, investorId))
    .run();
  const warning = await snapshotInvestor(investorId, `Pipeline: meeting logged`);
  revalidatePipeline();
  return { ok: true, warning };
}

/** Update the investor's next action from the sheet. */
export async function updateNextAction(id: number, text: string): Promise<ActionResult> {
  const existing = db.select().from(investors).where(eq(investors.id, id)).get();
  if (!existing) return { ok: false, error: `Investor #${id} not found.` };
  db.update(investors)
    .set({ nextAction: text.trim() || null, updatedAt: nowIso() })
    .where(eq(investors.id, id))
    .run();
  const warning = await snapshotInvestor(id, `Pipeline: next action for ${existing.name}`);
  revalidatePipeline();
  return { ok: true, warning };
}

/**
 * Founder-direct edits to the fund-card facts (check size, stage focus, HQ…).
 * Whitelisted so the sheet can't write arbitrary columns; an empty value
 * clears the field.
 */
const EDITABLE_PROFILE_FIELDS = {
  checkSize: "check size",
  stage: "stage focus",
  hq: "HQ",
  leadsRound: "leads round",
  fundVintage: "fund vintage",
  warmPath: "warm path",
} as const;

export type EditableProfileField = keyof typeof EDITABLE_PROFILE_FIELDS;

export async function updateInvestorProfileField(
  id: number,
  field: EditableProfileField,
  value: string,
): Promise<ActionResult> {
  const label = EDITABLE_PROFILE_FIELDS[field];
  if (!label) return { ok: false, error: `Field "${String(field)}" is not editable.` };
  const existing = db.select().from(investors).where(eq(investors.id, id)).get();
  if (!existing) return { ok: false, error: `Investor #${id} not found.` };
  const patch: Partial<typeof investors.$inferInsert> = { updatedAt: nowIso() };
  patch[field] = value.trim() || null;
  db.update(investors).set(patch).where(eq(investors.id, id)).run();
  const warning = await snapshotInvestor(id, `Pipeline: ${label} for ${existing.name}`);
  revalidatePipeline();
  return { ok: true, warning };
}

// ─── People (contacts) — founder-direct, like the profile-field edits ────────

export type ContactInput = {
  name: string;
  email?: string;
  role?: string;
  linkedin?: string;
  xHandle?: string;
  phone?: string;
  notes?: string;
  primary?: boolean;
};

const CONTACT_FIELDS = ["name", "email", "role", "linkedin", "xHandle", "phone", "notes", "primary"] as const;

/** Clear the primary flag on an org's other contacts — at most one is primary. */
function clearPrimaryContacts(investorId: number, exceptId?: number): void {
  const rows = db.select().from(contacts).where(eq(contacts.investorId, investorId)).all();
  for (const c of rows) {
    if (c.id !== exceptId && c.primary) {
      db.update(contacts).set({ primary: false, updatedAt: nowIso() }).where(eq(contacts.id, c.id)).run();
    }
  }
}

export async function addContact(investorId: number, input: ContactInput): Promise<ActionResult> {
  const name = input.name?.trim();
  if (!name) return { ok: false, error: "Name is required." };
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };
  const clean = (v?: string) => v?.trim() || null;
  if (input.primary) clearPrimaryContacts(investorId);
  db.insert(contacts)
    .values({
      investorId,
      name,
      email: clean(input.email),
      role: clean(input.role),
      linkedin: clean(input.linkedin),
      xHandle: clean(input.xHandle)?.replace(/^@/, "") ?? null,
      phone: clean(input.phone),
      notes: clean(input.notes),
      primary: Boolean(input.primary),
      source: "manual",
    })
    .run();
  const warning = await snapshotInvestor(investorId, `Pipeline: added contact ${name} to ${inv.name}`);
  revalidatePipeline();
  return { ok: true, warning };
}

export async function updateContact(id: number, patch: Partial<ContactInput>): Promise<ActionResult> {
  const row = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!row) return { ok: false, error: `Contact #${id} not found.` };
  const next: Partial<typeof contacts.$inferInsert> = { updatedAt: nowIso() };
  for (const key of CONTACT_FIELDS) {
    if (patch[key] === undefined) continue;
    if (key === "primary") {
      next.primary = Boolean(patch.primary);
    } else if (key === "name") {
      const name = patch.name?.trim();
      if (!name) return { ok: false, error: "Name cannot be empty." };
      next.name = name;
    } else if (key === "xHandle") {
      next.xHandle = patch.xHandle?.trim().replace(/^@/, "") || null;
    } else {
      next[key] = (patch[key] as string)?.trim() || null;
    }
  }
  if (patch.primary) clearPrimaryContacts(row.investorId, id);
  db.update(contacts).set(next).where(eq(contacts.id, id)).run();
  const warning = await snapshotInvestor(row.investorId, `Pipeline: updated contact ${row.name}`);
  revalidatePipeline();
  return { ok: true, warning };
}

export async function removeContact(id: number): Promise<ActionResult> {
  const row = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!row) return { ok: false, error: `Contact #${id} not found.` };
  db.delete(contacts).where(eq(contacts.id, id)).run();
  const warning = await snapshotInvestor(row.investorId, `Pipeline: removed contact ${row.name}`);
  revalidatePipeline();
  return { ok: true, warning };
}

export async function setPrimaryContact(id: number): Promise<ActionResult> {
  const row = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!row) return { ok: false, error: `Contact #${id} not found.` };
  clearPrimaryContacts(row.investorId, id);
  db.update(contacts).set({ primary: true, updatedAt: nowIso() }).where(eq(contacts.id, id)).run();
  const warning = await snapshotInvestor(row.investorId, `Pipeline: set ${row.name} as primary contact`);
  revalidatePipeline();
  return { ok: true, warning };
}

/**
 * Delegate work to the agent. Stays a proposal — the agent writes the content
 * and the founder reviews it in Approvals; this only queues the request.
 */
export async function createAgentAskProposal(
  investorId: number,
  ask: AgentAsk,
): Promise<ActionResult> {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };
  if (ask === "diligence-prep") {
    createProposal({
      kind: "tasks.add",
      summary: `Prep data room for ${inv.name}`,
      payload: { task: { text: `Prep data room for ${inv.name}`, investorId } },
    });
  } else if (ask === "intro") {
    createProposal({
      kind: "outreach.draft",
      summary: `Find warm path & draft intro for ${inv.name}`,
      payload: { draft: { investorId, kind: "intro-request" } },
    });
  } else {
    createProposal({
      kind: "outreach.draft",
      summary: `Draft follow-up to ${inv.name}`,
      payload: { draft: { investorId, kind: "follow-up" } },
    });
  }
  revalidatePipeline(["/agent/approvals"]);
  return { ok: true };
}

/** Everything the detail sheet needs in one fetch, pending proposals included. */
export async function getInvestorDetail(id: number) {
  const investor = db.select().from(investors).where(eq(investors.id, id)).get() ?? null;
  if (!investor) return null;
  const pendingProposals = listPendingProposals()
    .filter((p) => {
      try {
        return payloadInvestorId(p.kind, JSON.parse(p.payload) as Record<string, unknown>) === id;
      } catch {
        return false;
      }
    })
    .map((p) => {
      // Carry the structured before→after field rows so the sheet's proposal
      // banner can render a legible diff line (old muted → new foreground)
      // instead of approving blind. `changes` is already fully serializable.
      const view = buildProposalView(p);
      return {
        id: p.id,
        kind: p.kind,
        summary: p.summary,
        createdAt: p.createdAt,
        changes: view.changes,
      };
    });
  return {
    investor,
    logoSrc: resolveLogoSrc(investor.logo),
    signals: db
      .select()
      .from(investorSignals)
      .where(eq(investorSignals.investorId, id))
      .orderBy(
        sql`${investorSignals.publishedAt} IS NULL`,
        desc(investorSignals.publishedAt),
        desc(investorSignals.fetchedAt),
      )
      .all(),
    // Cached X feed — the firm's + its contacts' recent posts, consolidated and
    // recency-first (the post's own timestamp). Populated by refreshInvestorFeed.
    feed: db
      .select()
      .from(xPosts)
      .where(eq(xPosts.investorId, id))
      .orderBy(
        sql`${xPosts.createdAt} IS NULL`,
        desc(xPosts.createdAt),
        desc(xPosts.fetchedAt),
      )
      .limit(50)
      .all(),
    meetings: db.select().from(meetings).where(eq(meetings.investorId, id)).all(),
    communications: db
      .select()
      .from(communications)
      .where(eq(communications.investorId, id))
      .all(),
    contacts: db
      .select()
      .from(contacts)
      .where(eq(contacts.investorId, id))
      .orderBy(desc(contacts.primary), asc(contacts.id))
      .all(),
    tasks: db.select().from(tasks).where(eq(tasks.investorId, id)).all(),
    drafts: db.select().from(outreachDrafts).where(eq(outreachDrafts.investorId, id)).all(),
    objections: db.select().from(objections).where(eq(objections.investorId, id)).all(),
    pendingProposals,
    // Which integrations are configured — drives the Signals / Talking points
    // empty states without leaking key material to the client.
    capabilities: { exa: hasExaKey(), anthropic: hasAnthropicKey(), x: hasTwitterKey() },
  };
}

// ─── Stage (column) management ───────────────────────────────────────────────

export async function renameStage(id: number, label: string): Promise<ActionResult> {
  const trimmed = label.trim();
  if (!trimmed) return { ok: false, error: "Column name is required." };
  db.update(pipelineStages).set({ label: trimmed }).where(eq(pipelineStages.id, id)).run();
  revalidatePipeline();
  return { ok: true };
}

/**
 * New column at the end of the board (before the parked tray). The column's
 * label doubles as its (new) status string — statuses are free text, so a
 * custom column is just a custom status.
 */
export async function addStage(label: string): Promise<ActionResult> {
  const trimmed = label.trim();
  if (!trimmed) return { ok: false, error: "Column name is required." };
  const groups = getStageGroups();
  if (groups.some((g) => g.label.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, error: `A "${trimmed}" column already exists.` };
  }
  const board = groups.filter((g) => !g.collapsed);
  const sortOrder = (board.at(-1)?.sortOrder ?? -1) + 1;
  // Keep the parked tray sorted after the new column.
  for (const g of groups.filter((x) => x.collapsed && x.sortOrder <= sortOrder)) {
    db.update(pipelineStages)
      .set({ sortOrder: sortOrder + 1 })
      .where(eq(pipelineStages.id, g.id))
      .run();
  }
  db.insert(pipelineStages)
    .values({ label: trimmed, statuses: JSON.stringify([trimmed]), sortOrder })
    .run();
  revalidatePipeline();
  return { ok: true };
}

/** Persist a full column order (array of stage ids, left to right). */
export async function reorderStages(orderedIds: number[]): Promise<ActionResult> {
  orderedIds.forEach((id, i) => {
    db.update(pipelineStages).set({ sortOrder: i }).where(eq(pipelineStages.id, id)).run();
  });
  revalidatePipeline();
  return { ok: true };
}

/**
 * Remove a column. Cards holding its statuses are reassigned to `reassignToId`'s
 * default status when given; otherwise deletion is refused while occupied.
 */
export async function deleteStage(id: number, reassignToId?: number): Promise<ActionResult> {
  const groups = getStageGroups();
  const stage = groups.find((g) => g.id === id);
  if (!stage) return { ok: false, error: "Column not found." };

  const rows = db.select().from(investors).orderBy(asc(investors.id)).all();
  const occupants = rows.filter((r) => stage.statuses.includes(r.status));

  if (occupants.length > 0) {
    const target = groups.find((g) => g.id === reassignToId);
    if (!target || target.id === id) {
      return {
        ok: false,
        error: `"${stage.label}" still has ${occupants.length} investor(s). Move them first or pick a column to receive them.`,
      };
    }
    const newStatus = target.statuses[0] ?? target.label;
    for (const inv of occupants) {
      db.update(investors)
        .set({ status: newStatus, updatedAt: nowIso() })
        .where(eq(investors.id, inv.id))
        .run();
      try {
        const fresh = db.select().from(investors).where(eq(investors.id, inv.id)).get();
        if (fresh) writeInvestorProfile(fresh);
      } catch {
        /* best-effort mirror */
      }
    }
  }

  db.delete(pipelineStages).where(eq(pipelineStages.id, id)).run();
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, `Pipeline: removed column "${stage.label}"`);
  revalidatePipeline();
  return { ok: true };
}

// ─── Agent proposal review, inline on the board ──────────────────────────────

export async function approveProposalFromBoard(id: number): Promise<ActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePipeline(["/agent/approvals"]);
  return { ok: true };
}

/** Batch-approve (ghost stacks). Continues past per-item failures. */
export async function approveProposals(ids: number[]): Promise<ActionResult> {
  let applied = 0;
  const failures: string[] = [];
  for (const id of ids) {
    try {
      await applyProposal(id);
      applied += 1;
    } catch (err) {
      failures.push(`#${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  revalidatePipeline(["/agent/approvals"]);
  if (failures.length > 0) {
    return {
      ok: applied > 0,
      warning: `Applied ${applied}/${ids.length}; failed — ${failures.join("; ")}`,
      error: applied === 0 ? failures.join("; ") : undefined,
    };
  }
  return { ok: true };
}

export async function rejectProposalFromBoard(id: number): Promise<ActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePipeline(["/agent/approvals"]);
  return { ok: true };
}
