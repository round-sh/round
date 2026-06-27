/**
 * Characterization tests for the founder-direct pipeline mutations. These pin
 * the CURRENT behavior of app/(app)/crm/pipeline/actions.ts — especially the
 * round⇄scenario commit sync (syncCommitToScenario) that a Wave 2 reconcile
 * extraction will touch — so a behavior-preserving refactor can be proven safe.
 *
 * If current behavior looks odd, it's still asserted here (bugs are out of
 * scope). Paths needing ANTHROPIC_API_KEY / EXA_API_KEY are not exercised.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// revalidatePath throws outside a request context — stub it (hoisted by vitest).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { db } from "@/db";
import {
  contacts,
  investors,
  objections,
  pipelineStages,
  scenarios,
  tasks,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import { toScenarioInput } from "@/lib/round/serialize";
import { liveRaise } from "@/lib/round/raise";
import {
  clearTables,
  initTestWorkspace,
  seedBaseScenario as seedBaseScenarioRaw,
} from "@/test/support/workspace";

// The harness types its db param structurally narrower than the real DB Proxy;
// wrap so callers pass `db` without a TS2345 at each call site.
const seedBaseScenario = () =>
  seedBaseScenarioRaw(db as unknown as Parameters<typeof seedBaseScenarioRaw>[0]);

import {
  addContact,
  addInvestorTask,
  addInvestorToSafe,
  addStage,
  captureObjection,
  removeContact,
  renameStage,
  setPrimaryContact,
  updateContact,
  updateInvestorStatus,
  updateNextAction,
} from "./actions";

/** Insert a bare investor row and return its assigned id. */
function seedInvestor(name: string, overrides: Record<string, unknown> = {}): number {
  db.insert(investors).values({ name, ...overrides }).run();
  const row = db
    .select()
    .from(investors)
    .where(eq(investors.name, name))
    .get() as { id: number };
  return row.id;
}

/** Read back the active (default) scenario's live-raise round + its checks. */
function liveRaiseNow() {
  const rows = db.select().from(scenarios).all();
  const input = toScenarioInput(rows.find((r) => r.isDefault)!);
  return liveRaise(input);
}

beforeAll(() => {
  initTestWorkspace();
});

beforeEach(() => {
  clearTables(db, [
    contacts,
    objections,
    tasks,
    pipelineStages,
    investors,
    scenarios,
  ]);
});

describe("updateInvestorStatus", () => {
  it("writes the status and stamps updatedAt", async () => {
    const id = seedInvestor("Acme Capital", { status: "Not started" });

    const result = await updateInvestorStatus(id, "Meeting set");

    expect(result.ok).toBe(true);
    const row = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(row.status).toBe("Meeting set");
    expect(row.updatedAt).toBeTruthy();
    // No commit object → committedAmount untouched (stays null).
    expect(row.committedAmount).toBeNull();
  });

  it("rejects an unknown status without touching the row", async () => {
    const id = seedInvestor("Acme Capital", { status: "Not started" });

    const result = await updateInvestorStatus(id, "Totally Made Up");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("Totally Made Up");
    const row = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(row.status).toBe("Not started");
  });

  it("returns an error for a missing investor", async () => {
    const result = await updateInvestorStatus(99999, "Committed");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("99999");
  });
});

describe("updateInvestorStatus — commit sync into the active scenario", () => {
  beforeEach(() => {
    seedBaseScenario();
  });

  it("appends a committed check to the live round when the investor has none", async () => {
    const id = seedInvestor("New Committer");
    const before = liveRaiseNow();
    const liveRoundId = before.round!.id;
    const countBefore = before.checks.length;

    const result = await updateInvestorStatus(id, "Committed", {
      committedAmount: 250_000,
    });

    expect(result.ok).toBe(true);
    // Investor row holds the numeric commit.
    const inv = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(inv.committedAmount).toBe(250_000);

    // The scenario's live round gained one committed check mirroring the commit.
    const after = liveRaiseNow();
    expect(after.checks.length).toBe(countBefore + 1);
    const check = after.checks.find((c) => c.investorId === id)!;
    expect(check).toBeDefined();
    expect(check.amount).toBe(250_000);
    expect(check.status).toBe("committed");
    expect(check.investor).toBe("New Committer");
    expect(check.roundId).toBe(liveRoundId);
    // Base's live round is the Pre-Seed SAFE → safe_post instrument.
    expect(check.instrument).toBe("safe_post");
  });

  it("downgrades a committed check back to planned when the commit is cleared (null)", async () => {
    const id = seedInvestor("Undo Committer");

    // First land in Committed with an amount → creates the committed check.
    await updateInvestorStatus(id, "Committed", { committedAmount: 100_000 });
    const committed = liveRaiseNow().checks.find((c) => c.investorId === id)!;
    expect(committed.status).toBe("committed");

    // Then clear the commit (undo) → the check is downgraded to planned, not removed.
    const result = await updateInvestorStatus(id, "Met", { committedAmount: null });

    expect(result.ok).toBe(true);
    const inv = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(inv.committedAmount).toBeNull();

    const after = liveRaiseNow();
    const check = after.checks.find((c) => c.investorId === id)!;
    expect(check).toBeDefined();
    expect(check.status).toBe("planned");
    // The check is downgraded, not deleted.
    expect(after.checks.filter((c) => c.investorId === id).length).toBe(1);
  });

  it("updates the existing check's amount on a second commit instead of adding another", async () => {
    const id = seedInvestor("Re-Committer");

    await updateInvestorStatus(id, "Committed", { committedAmount: 100_000 });
    const countAfterFirst = liveRaiseNow().checks.length;

    await updateInvestorStatus(id, "Committed", { committedAmount: 400_000 });

    const after = liveRaiseNow();
    expect(after.checks.length).toBe(countAfterFirst);
    const check = after.checks.find((c) => c.investorId === id)!;
    expect(check.amount).toBe(400_000);
    expect(check.status).toBe("committed");
  });

  it("does not sync to the scenario when no commit object is passed", async () => {
    const id = seedInvestor("No Commit");
    const countBefore = liveRaiseNow().checks.length;

    await updateInvestorStatus(id, "Committed");

    const after = liveRaiseNow();
    expect(after.checks.length).toBe(countBefore);
    expect(after.checks.find((c) => c.investorId === id)).toBeUndefined();
  });
});

describe("addInvestorToSafe", () => {
  beforeEach(() => {
    seedBaseScenario();
  });

  it("appends a planned zero-amount check to the live round", async () => {
    const id = seedInvestor("SAFE Joiner");
    const before = liveRaiseNow();
    const liveRoundId = before.round!.id;
    const countBefore = before.checks.length;

    const result = await addInvestorToSafe(id);

    expect(result.ok).toBe(true);
    expect(result.message).toContain("SAFE Joiner");

    const after = liveRaiseNow();
    expect(after.checks.length).toBe(countBefore + 1);
    const check = after.checks.find((c) => c.investorId === id)!;
    expect(check).toBeDefined();
    expect(check.amount).toBe(0);
    expect(check.status).toBe("planned");
    expect(check.roundId).toBe(liveRoundId);
  });

  it("is idempotent: a second add reports already-present and does not duplicate", async () => {
    const id = seedInvestor("SAFE Joiner");
    await addInvestorToSafe(id);
    const countAfterFirst = liveRaiseNow().checks.length;

    const result = await addInvestorToSafe(id);

    expect(result.ok).toBe(true);
    expect(result.message).toContain("already in");
    expect(liveRaiseNow().checks.length).toBe(countAfterFirst);
  });

  it("errors for a missing investor", async () => {
    const result = await addInvestorToSafe(424242);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
  });
});

describe("addInvestorTask", () => {
  it("inserts a task with trimmed text and returns ok", async () => {
    const id = seedInvestor("Task Org");

    const result = await addInvestorTask(id, "  follow up next week  ", "2026-07-01");

    expect(result.ok).toBe(true);
    const rows = db.select().from(tasks).where(eq(tasks.investorId, id)).all();
    expect(rows.length).toBe(1);
    expect(rows[0].text).toBe("follow up next week");
    expect(rows[0].dueAt).toBe("2026-07-01");
  });

  it("rejects empty task text without inserting", async () => {
    const id = seedInvestor("Task Org");

    const result = await addInvestorTask(id, "   ");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("required");
    expect(db.select().from(tasks).where(eq(tasks.investorId, id)).all().length).toBe(0);
  });
});

describe("captureObjection", () => {
  it("inserts an objection row; empty detail stored as null", async () => {
    const id = seedInvestor("Passer");

    const result = await captureObjection(id, "Too early", "");

    expect(result.ok).toBe(true);
    const rows = db.select().from(objections).where(eq(objections.investorId, id)).all();
    expect(rows.length).toBe(1);
    expect(rows[0].category).toBe("Too early");
    expect(rows[0].detail).toBeNull();
  });
});

describe("updateNextAction", () => {
  it("writes the trimmed next action and updatedAt", async () => {
    const id = seedInvestor("Next Action Org");

    const result = await updateNextAction(id, "  send deck  ");

    expect(result.ok).toBe(true);
    const row = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(row.nextAction).toBe("send deck");
    expect(row.updatedAt).toBeTruthy();
  });

  it("clears the next action to null when given blank text", async () => {
    const id = seedInvestor("Next Action Org", { nextAction: "old" });

    await updateNextAction(id, "   ");

    const row = db.select().from(investors).where(eq(investors.id, id)).get()!;
    expect(row.nextAction).toBeNull();
  });
});

describe("contacts — at-most-one-primary invariant", () => {
  it("adding a second primary contact demotes the previous primary", async () => {
    const orgId = seedInvestor("Contact Org");

    await addContact(orgId, { name: "Alice", primary: true });
    await addContact(orgId, { name: "Bob", primary: true });

    const rows = db.select().from(contacts).where(eq(contacts.investorId, orgId)).all();
    expect(rows.length).toBe(2);
    const primaries = rows.filter((c) => c.primary);
    expect(primaries.length).toBe(1);
    expect(primaries[0].name).toBe("Bob");
  });

  it("strips a leading @ from xHandle on insert", async () => {
    const orgId = seedInvestor("Contact Org");
    await addContact(orgId, { name: "Carol", xHandle: "@carol" });
    const row = db.select().from(contacts).where(eq(contacts.investorId, orgId)).get()!;
    expect(row.xHandle).toBe("carol");
  });

  it("setPrimaryContact promotes one and demotes the rest", async () => {
    const orgId = seedInvestor("Contact Org");
    await addContact(orgId, { name: "Alice", primary: true });
    await addContact(orgId, { name: "Bob" });
    const bob = db
      .select()
      .from(contacts)
      .where(eq(contacts.name, "Bob"))
      .get()!;

    const result = await setPrimaryContact(bob.id);

    expect(result.ok).toBe(true);
    const rows = db.select().from(contacts).where(eq(contacts.investorId, orgId)).all();
    const primaries = rows.filter((c) => c.primary);
    expect(primaries.length).toBe(1);
    expect(primaries[0].name).toBe("Bob");
  });

  it("updateContact setting primary demotes the others", async () => {
    const orgId = seedInvestor("Contact Org");
    await addContact(orgId, { name: "Alice", primary: true });
    await addContact(orgId, { name: "Bob" });
    const bob = db.select().from(contacts).where(eq(contacts.name, "Bob")).get()!;

    await updateContact(bob.id, { primary: true });

    const rows = db.select().from(contacts).where(eq(contacts.investorId, orgId)).all();
    const primaries = rows.filter((c) => c.primary);
    expect(primaries.length).toBe(1);
    expect(primaries[0].name).toBe("Bob");
  });

  it("removeContact deletes the row", async () => {
    const orgId = seedInvestor("Contact Org");
    await addContact(orgId, { name: "Alice" });
    const alice = db.select().from(contacts).where(eq(contacts.name, "Alice")).get()!;

    const result = await removeContact(alice.id);

    expect(result.ok).toBe(true);
    expect(db.select().from(contacts).where(eq(contacts.id, alice.id)).all().length).toBe(0);
  });
});

describe("stage management", () => {
  it("renameStage updates the column label", async () => {
    db.insert(pipelineStages)
      .values({ label: "Sourced", statuses: JSON.stringify(["Not started"]), sortOrder: 0 })
      .run();
    const stage = db.select().from(pipelineStages).get()!;

    const result = await renameStage(stage.id, "  Prospecting  ");

    expect(result.ok).toBe(true);
    const row = db.select().from(pipelineStages).where(eq(pipelineStages.id, stage.id)).get()!;
    expect(row.label).toBe("Prospecting");
  });

  it("renameStage rejects a blank label", async () => {
    db.insert(pipelineStages)
      .values({ label: "Sourced", statuses: "[]", sortOrder: 0 })
      .run();
    const stage = db.select().from(pipelineStages).get()!;

    const result = await renameStage(stage.id, "   ");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("required");
  });

  it("addStage appends a column whose status mirrors its label", async () => {
    // getStageGroups lazily seeds the default groups on first read, so the new
    // column lands at the end of the default board (before the parked tray).
    const result = await addStage("Champions");

    expect(result.ok).toBe(true);
    const added = db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.label, "Champions"))
      .get()!;
    expect(added).toBeDefined();
    expect(JSON.parse(added.statuses)).toEqual(["Champions"]);
  });

  it("addStage rejects a duplicate column label (case-insensitive)", async () => {
    await addStage("Champions");

    const result = await addStage("champions");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("already exists");
  });
});
