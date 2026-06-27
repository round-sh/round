import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// revalidatePath throws outside a request context — stub it (hoisted by vitest).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { db } from "@/db";
import { investors, tasks } from "@/db/schema";
import { initTestWorkspace, clearTables } from "@/test/support/workspace";
import {
  updateTask,
  completeTask,
  reopenTask,
  rescheduleTask,
  setTaskPinned,
  cancelTask,
} from "./actions";

/**
 * Characterization tests for the Tasks board server actions. These lock in the
 * CURRENT behavior (return shape + resulting DB row) so a behavior-preserving
 * refactor can be proven safe. The git snapshot (commitWorkspace) is best-effort
 * in a temp dir and is allowed to run. We assert what the code DOES today.
 */

beforeAll(() => {
  initTestWorkspace();
});

beforeEach(() => {
  clearTables(db, [tasks, investors]);
});

/** Insert a task directly and return its id. */
function seedTask(values: Partial<typeof tasks.$inferInsert> = {}): number {
  const [row] = db
    .insert(tasks)
    .values({ text: "Seed task", ...values })
    .returning({ id: tasks.id })
    .all();
  return row.id;
}

function getTask(id: number) {
  return db.select().from(tasks).where(eq(tasks.id, id)).get();
}

describe("updateTask", () => {
  it("patches text, dueAt, investorId, notes and bumps updatedAt", async () => {
    const [inv] = db
      .insert(investors)
      .values({ name: "Acme Capital" })
      .returning({ id: investors.id })
      .all();
    const id = seedTask({ text: "Old text", updatedAt: "2020-01-01T00:00:00.000Z" });

    const res = await updateTask(id, {
      text: "New text",
      dueAt: "2030-05-01",
      investorId: inv.id,
      notes: "  some notes  ",
    });

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.text).toBe("New text");
    expect(row.dueAt).toBe("2030-05-01");
    expect(row.investorId).toBe(inv.id);
    // notes are trimmed.
    expect(row.notes).toBe("some notes");
    expect(row.updatedAt).not.toBe("2020-01-01T00:00:00.000Z");
  });

  it("trims text and rejects a blank title without writing", async () => {
    const id = seedTask({ text: "Keep me" });

    const res = await updateTask(id, { text: "   " });

    expect(res).toEqual({ ok: false, error: "Task text can't be empty." });
    // The row is unchanged.
    expect(getTask(id)!.text).toBe("Keep me");
  });

  it("trims text when non-empty", async () => {
    const id = seedTask({ text: "Old" });
    const res = await updateTask(id, { text: "  Trimmed  " });
    expect(res).toEqual({ ok: true });
    expect(getTask(id)!.text).toBe("Trimmed");
  });

  it("clears dueAt / investorId / notes when given falsy values", async () => {
    const id = seedTask({ text: "t", dueAt: "2030-01-01", investorId: 5, notes: "n" });

    const res = await updateTask(id, { dueAt: "", investorId: null, notes: "   " });

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.dueAt).toBeNull();
    expect(row.investorId).toBeNull();
    expect(row.notes).toBeNull();
  });

  it("returns ok without touching the row when the patch is empty", async () => {
    const id = seedTask({ text: "t", updatedAt: "2020-01-01T00:00:00.000Z" });

    const res = await updateTask(id, {});

    expect(res).toEqual({ ok: true });
    // updatedAt is NOT bumped because the write is skipped.
    expect(getTask(id)!.updatedAt).toBe("2020-01-01T00:00:00.000Z");
  });

  it("returns not-found for a missing task", async () => {
    const res = await updateTask(9999, { text: "x" });
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});

describe("completeTask", () => {
  it("marks status done and stamps doneAt + updatedAt", async () => {
    const id = seedTask({ text: "t", status: "open", updatedAt: "2020-01-01T00:00:00.000Z" });

    const res = await completeTask(id);

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.status).toBe("done");
    expect(row.doneAt).toBeTruthy();
    // doneAt and updatedAt are stamped with the same value.
    expect(row.updatedAt).toBe(row.doneAt);
  });

  it("returns not-found for a missing task", async () => {
    const res = await completeTask(9999);
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});

describe("reopenTask", () => {
  it("sets status open and clears doneAt", async () => {
    const id = seedTask({ text: "t", status: "done", doneAt: "2025-01-01T00:00:00.000Z" });

    const res = await reopenTask(id);

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.status).toBe("open");
    expect(row.doneAt).toBeNull();
  });

  it("does NOT clear canceledAt (only doneAt)", async () => {
    const id = seedTask({ text: "t", status: "canceled", canceledAt: "2025-01-01T00:00:00.000Z" });

    const res = await reopenTask(id);

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.status).toBe("open");
    // Current behavior: reopenTask leaves canceledAt untouched.
    expect(row.canceledAt).toBe("2025-01-01T00:00:00.000Z");
  });

  it("returns not-found for a missing task", async () => {
    const res = await reopenTask(9999);
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});

describe("rescheduleTask", () => {
  it("sets a new dueAt and bumps updatedAt", async () => {
    const id = seedTask({ text: "t", dueAt: null, updatedAt: "2020-01-01T00:00:00.000Z" });

    const res = await rescheduleTask(id, "2031-12-25");

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.dueAt).toBe("2031-12-25");
    expect(row.updatedAt).not.toBe("2020-01-01T00:00:00.000Z");
  });

  it("clears dueAt when passed null", async () => {
    const id = seedTask({ text: "t", dueAt: "2030-01-01" });

    const res = await rescheduleTask(id, null);

    expect(res).toEqual({ ok: true });
    expect(getTask(id)!.dueAt).toBeNull();
  });

  it("returns not-found for a missing task", async () => {
    const res = await rescheduleTask(9999, "2030-01-01");
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});

describe("setTaskPinned", () => {
  it("pins a task", async () => {
    const id = seedTask({ text: "t", pinned: false });

    const res = await setTaskPinned(id, true);

    expect(res).toEqual({ ok: true });
    expect(getTask(id)!.pinned).toBe(true);
  });

  it("unpins a task", async () => {
    const id = seedTask({ text: "t", pinned: true });

    const res = await setTaskPinned(id, false);

    expect(res).toEqual({ ok: true });
    expect(getTask(id)!.pinned).toBe(false);
  });

  it("returns not-found for a missing task", async () => {
    const res = await setTaskPinned(9999, true);
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});

describe("cancelTask", () => {
  it("marks status canceled and stamps canceledAt + updatedAt", async () => {
    const id = seedTask({ text: "t", status: "open" });

    const res = await cancelTask(id);

    expect(res).toEqual({ ok: true });
    const row = getTask(id)!;
    expect(row.status).toBe("canceled");
    expect(row.canceledAt).toBeTruthy();
    // canceledAt and updatedAt are stamped with the same value.
    expect(row.updatedAt).toBe(row.canceledAt);
  });

  it("returns not-found for a missing task", async () => {
    const res = await cancelTask(9999);
    expect(res).toEqual({ ok: false, error: "Task #9999 not found." });
  });
});
