import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../../../db";
import { tasks } from "../../../../db/schema";
import { diffPatch } from "../format";
import { nowIso, trimOrNull } from "../shared";
import type { ProposalHandler } from "../types";

/** `tasks.add` / `tasks.update` / `tasks.done` / `tasks.cancel`. */

const TaskAddSchema = z.object({
  task: z.object({
    text: z.string().min(1),
    investorId: z.number().nullish(),
    meetingId: z.number().nullish(),
    dueAt: z.string().nullish(),
  }),
});
type TaskAdd = z.infer<typeof TaskAddSchema>;

const TaskUpdateSchema = z.object({
  id: z.number(),
  patch: z.object({
    text: z.string().optional(),
    dueAt: z.string().nullish(),
    investorId: z.number().nullish(),
    notes: z.string().nullish(),
  }),
});
type TaskUpdate = z.infer<typeof TaskUpdateSchema>;

const IdSchema = z.object({ id: z.number() });

export const tasksAddHandler: ProposalHandler<TaskAdd> = {
  kind: "tasks.add",
  label: "New task",
  schema: TaskAddSchema,
  apply: (p) => {
    const [created] = db
      .insert(tasks)
      .values({
        text: p.task.text,
        investorId: p.task.investorId ?? null,
        meetingId: p.task.meetingId ?? null,
        dueAt: p.task.dueAt ?? null,
      })
      .returning({ id: tasks.id })
      .all();
    return `Added task #${created.id}.`;
  },
  investorId: (p) => p.task?.investorId ?? null,
};

export const tasksUpdateHandler: ProposalHandler<TaskUpdate> = {
  kind: "tasks.update",
  label: "Task update",
  schema: TaskUpdateSchema,
  apply: (p) => {
    const next: Record<string, unknown> = { updatedAt: nowIso() };
    // Mirror the founder-facing updateTask validation so the agent path can't
    // write a blank/untrimmed title into the NOT NULL column.
    if (p.patch.text !== undefined) {
      const text = String(p.patch.text).trim();
      if (!text) throw new Error("tasks.update: text cannot be empty");
      next.text = text;
    }
    if (p.patch.dueAt !== undefined) next.dueAt = p.patch.dueAt ?? null;
    if (p.patch.investorId !== undefined) next.investorId = p.patch.investorId ?? null;
    if (p.patch.notes !== undefined) next.notes = trimOrNull(p.patch.notes);
    db.update(tasks).set(next).where(eq(tasks.id, p.id)).run();
    return `Updated task #${p.id}.`;
  },
  changes: (p) => {
    const current =
      p.id == null
        ? undefined
        : (db.select().from(tasks).where(eq(tasks.id, p.id)).get() as Record<string, unknown> | undefined);
    return diffPatch((p.patch as Record<string, unknown>) ?? {}, current);
  },
  touchedUpdatedAt: (p) =>
    p.id == null ? null : db.select().from(tasks).where(eq(tasks.id, p.id)).get()?.updatedAt ?? null,
  investorId: (p) => p.patch?.investorId ?? null,
  taskId: (p) => p.id ?? null,
};

export const tasksDoneHandler: ProposalHandler<{ id: number }> = {
  kind: "tasks.done",
  label: "Task done",
  schema: IdSchema,
  apply: (p) => {
    db.update(tasks)
      .set({ status: "done", doneAt: nowIso(), updatedAt: nowIso() })
      .where(eq(tasks.id, p.id))
      .run();
    return `Marked task #${p.id} done.`;
  },
  taskId: (p) => p.id ?? null,
};

export const tasksCancelHandler: ProposalHandler<{ id: number }> = {
  kind: "tasks.cancel",
  label: "Task canceled",
  schema: IdSchema,
  apply: (p) => {
    db.update(tasks)
      .set({ status: "canceled", canceledAt: nowIso(), updatedAt: nowIso() })
      .where(eq(tasks.id, p.id))
      .run();
    return `Canceled task #${p.id}.`;
  },
  taskId: (p) => p.id ?? null,
};
