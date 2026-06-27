// Characterization tests for the Outreach worklist server actions. These lock
// in the CURRENT behavior of the non-AI mutations (mark sent, save edit, dismiss,
// approve, diligence-prep proposal) so a behavior-preserving refactor can be
// proven safe. AI paths (compose/regenerate) are exercised only for their
// documented no-ANTHROPIC_API_KEY early-return behavior — no network calls.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

// revalidatePath throws outside a request context — stub next/cache (hoisted).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { db } from "@/db";
import { agentActions, investors, outreachDrafts } from "@/db/schema";
import { clearTables, initTestWorkspace } from "@/test/support/workspace";
import { localIso } from "@/lib/crm/dates";

import {
  approveOutreachDraft,
  createOutreachProposal,
  dismissOutreachDraft,
  markDraftSent,
  regenerateOutreachDraft,
  saveDraftEdit,
} from "./actions";

// These specs deliberately run with no ANTHROPIC_API_KEY so the model is never
// called. Guard against a key leaking in from the dev env.
const HAD_ANTHROPIC = process.env.ANTHROPIC_API_KEY;

function insertInvestor(over: Partial<typeof investors.$inferInsert> = {}) {
  const [row] = db
    .insert(investors)
    .values({ name: "Acme Capital", status: "Not started", ...over })
    .returning()
    .all();
  return row;
}

function insertDraft(over: Partial<typeof outreachDrafts.$inferInsert> = {}) {
  const [row] = db
    .insert(outreachDrafts)
    .values({ kind: "intro-request", subject: "Hi", body: "Body", status: "draft", ...over })
    .returning()
    .all();
  return row;
}

beforeAll(() => {
  initTestWorkspace();
  delete process.env.ANTHROPIC_API_KEY;
});

beforeEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  clearTables(db, [outreachDrafts, investors, agentActions]);
});

describe("markDraftSent", () => {
  it("stamps the draft sent, refreshes lastContactAt, and advances an early-funnel investor to 'Outreach sent'", async () => {
    const inv = insertInvestor({ status: "Not started", lastContactAt: null });
    const draft = insertDraft({ investorId: inv.id, status: "draft" });

    const result = await markDraftSent(draft.id);
    expect(result).toEqual({ ok: true });

    const freshDraft = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draft.id)).get();
    expect(freshDraft?.status).toBe("sent");

    const freshInv = db.select().from(investors).where(eq(investors.id, inv.id)).get();
    expect(freshInv?.status).toBe("Outreach sent");
    expect(freshInv?.lastContactAt).toBe(localIso(new Date()));
  });

  it("advances a 'Warm path building' investor to 'Outreach sent'", async () => {
    const inv = insertInvestor({ status: "Warm path building" });
    const draft = insertDraft({ investorId: inv.id });

    await markDraftSent(draft.id);

    const freshInv = db.select().from(investors).where(eq(investors.id, inv.id)).get();
    expect(freshInv?.status).toBe("Outreach sent");
  });

  it("does NOT un-advance an already-engaged investor (keeps 'Replied') but still stamps lastContactAt", async () => {
    const inv = insertInvestor({ status: "Replied", lastContactAt: "2000-01-01" });
    const draft = insertDraft({ investorId: inv.id });

    await markDraftSent(draft.id);

    const freshInv = db.select().from(investors).where(eq(investors.id, inv.id)).get();
    expect(freshInv?.status).toBe("Replied");
    expect(freshInv?.lastContactAt).toBe(localIso(new Date()));
  });

  it("marks the draft sent even when it has no linked investor", async () => {
    const draft = insertDraft({ investorId: null });

    const result = await markDraftSent(draft.id);
    expect(result).toEqual({ ok: true });

    const freshDraft = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draft.id)).get();
    expect(freshDraft?.status).toBe("sent");
  });

  it("returns an error and mutates nothing for an unknown draft id", async () => {
    const result = await markDraftSent(99999);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("saveDraftEdit", () => {
  it("updates subject and body (trimmed) on an existing draft", async () => {
    const draft = insertDraft({ subject: "old", body: "old body" });

    const result = await saveDraftEdit(draft.id, { subject: "  New subject  ", body: "  New body  " });
    expect(result).toEqual({ ok: true });

    const fresh = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draft.id)).get();
    expect(fresh?.subject).toBe("New subject");
    expect(fresh?.body).toBe("New body");
  });

  it("clears a field to null when the trimmed patch value is empty", async () => {
    const draft = insertDraft({ subject: "old", body: "old body" });

    await saveDraftEdit(draft.id, { subject: "   " });

    const fresh = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draft.id)).get();
    expect(fresh?.subject).toBeNull();
    expect(fresh?.body).toBe("old body");
  });

  it("is a no-op (ok:true) when the patch has no subject/body keys", async () => {
    const draft = insertDraft({ subject: "keep", body: "keep body" });

    const result = await saveDraftEdit(draft.id, {});
    expect(result).toEqual({ ok: true });

    const fresh = db.select().from(outreachDrafts).where(eq(outreachDrafts.id, draft.id)).get();
    expect(fresh?.subject).toBe("keep");
    expect(fresh?.body).toBe("keep body");
  });

  it("returns an error for an unknown draft id", async () => {
    const result = await saveDraftEdit(99999, { subject: "x" });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("createOutreachProposal — diligence-prep (non-AI)", () => {
  it("creates a tasks.add proposal and returns ok for the diligence-prep ask", async () => {
    const inv = insertInvestor({ name: "Acme Capital" });

    const result = await createOutreachProposal(inv.id, "diligence-prep");
    expect(result).toEqual({ ok: true });

    const row = db.select().from(agentActions).where(eq(agentActions.kind, "tasks.add")).get();
    expect(row).toBeTruthy();
    expect(row?.status).toBe("pending");
    expect(row?.summary).toBe("Prep data room for Acme Capital");
    const payload = JSON.parse(row!.payload);
    expect(payload.task).toEqual({ text: "Prep data room for Acme Capital", investorId: inv.id });
  });

  it("returns an error for an unknown investor", async () => {
    const result = await createOutreachProposal(99999, "diligence-prep");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
  });

  it("returns the missing-key error for an intro ask when ANTHROPIC_API_KEY is unset (no model call)", async () => {
    const inv = insertInvestor();

    const result = await createOutreachProposal(inv.id, "intro");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("ANTHROPIC_API_KEY");

    // No proposal should have been written.
    const any = db.select().from(agentActions).all();
    expect(any).toHaveLength(0);
  });
});

describe("regenerateOutreachDraft — no key", () => {
  it("returns the missing-key error when ANTHROPIC_API_KEY is unset (no model call)", async () => {
    const result = await regenerateOutreachDraft(1);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("ANTHROPIC_API_KEY");
  });
});

describe("dismissOutreachDraft", () => {
  it("rejects a pending outreach.draft proposal (status → rejected, no draft written)", async () => {
    const inv = insertInvestor();
    const [proposal] = db
      .insert(agentActions)
      .values({
        kind: "outreach.draft",
        summary: "Draft intro",
        payload: JSON.stringify({
          draft: { investorId: inv.id, kind: "intro-request", subject: "Hi", body: "Body" },
        }),
        status: "pending",
      })
      .returning()
      .all();

    const result = await dismissOutreachDraft(proposal.id);
    expect(result).toEqual({ ok: true });

    const fresh = db.select().from(agentActions).where(eq(agentActions.id, proposal.id)).get();
    expect(fresh?.status).toBe("rejected");

    // No outreach_drafts row should have been created.
    expect(db.select().from(outreachDrafts).all()).toHaveLength(0);
  });

  it("returns an error for an unknown proposal id", async () => {
    const result = await dismissOutreachDraft(99999);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });
});

describe("approveOutreachDraft", () => {
  it("applies a pending outreach.draft proposal — writes the draft row and marks the proposal applied", async () => {
    const inv = insertInvestor();
    const [proposal] = db
      .insert(agentActions)
      .values({
        kind: "outreach.draft",
        summary: "Draft intro",
        payload: JSON.stringify({
          draft: { investorId: inv.id, kind: "intro-request", subject: "Hello there", body: "Body text" },
        }),
        status: "pending",
      })
      .returning()
      .all();

    const result = await approveOutreachDraft(proposal.id);
    expect(result).toEqual({ ok: true });

    const fresh = db.select().from(agentActions).where(eq(agentActions.id, proposal.id)).get();
    expect(fresh?.status).toBe("applied");
    expect(fresh?.appliedAt).toBeTruthy();

    const written = db.select().from(outreachDrafts).where(eq(outreachDrafts.investorId, inv.id)).get();
    expect(written).toBeTruthy();
    expect(written?.subject).toBe("Hello there");
    expect(written?.body).toBe("Body text");
    expect(written?.kind).toBe("intro-request");
  });

  it("returns an error for an unknown proposal id", async () => {
    const result = await approveOutreachDraft(99999);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });
});

// Restore the dev env key after the suite so concurrent specs are unaffected.
afterAll(() => {
  if (HAD_ANTHROPIC !== undefined) process.env.ANTHROPIC_API_KEY = HAD_ANTHROPIC;
});
