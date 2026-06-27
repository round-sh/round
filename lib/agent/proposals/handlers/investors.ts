import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../../../db";
import { investors } from "../../../../db/schema";
import { diffPatch } from "../format";
import { nowIso, syncProfile } from "../shared";
import type { DuplicateOf, ProposalHandler } from "../types";
import { applyEmailLog, applyMeeting } from "./comms";

/**
 * `investors.add` + `investors.update`. A new-prospect add can carry an intro
 * (a completed first meeting → meeting log, every other touch → communication)
 * which is logged at apply time against the freshly-created row so it counts
 * immediately. Update supports field-level approval (enrichment review): only
 * the founder-accepted subset of the patch applies.
 */

type InvestorPatch = Partial<typeof investors.$inferInsert>;

// `investor` is any subset of investor columns; only `name` is required. The
// patch fields are validated structurally by the column types at insert time.
const InvestorAddSchema = z
  .object({
    investor: z.object({ name: z.string().min(1) }).passthrough(),
    introMeeting: z.record(z.string(), z.unknown()).optional(),
    introCommunication: z.record(z.string(), z.unknown()).optional(),
    possibleDuplicate: z
      .object({
        investorId: z.number(),
        investorName: z.string(),
        similarity: z.number().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
type InvestorAdd = z.infer<typeof InvestorAddSchema>;

const InvestorUpdateSchema = z.object({
  id: z.number(),
  patch: z.record(z.string(), z.unknown()),
});
type InvestorUpdate = z.infer<typeof InvestorUpdateSchema>;

function applyAdd(p: InvestorAdd): string {
  const [created] = db
    .insert(investors)
    .values({ ...(p.investor as InvestorPatch), name: p.investor.name })
    .returning()
    .all();
  syncProfile(created.id);

  // The intro is logged now, tied to the row we just created, so the advisor
  // intro is counted (and shows in Activity) the moment the prospect enters the
  // CRM — routed into the lane its status implies.
  if (p.introMeeting) {
    const meetingResult = applyMeeting({ ...p.introMeeting, investorId: created.id });
    return `Added investor #${created.id} (${created.name}). ${meetingResult}`;
  }
  if (p.introCommunication) {
    const emailResult = applyEmailLog({ ...p.introCommunication, investorId: created.id });
    return `Added investor #${created.id} (${created.name}). ${emailResult}`;
  }
  return `Added investor #${created.id} (${created.name}).`;
}

function applyUpdate(p: InvestorUpdate, acceptedFields?: string[]): string {
  // Field-level approval (enrichment review): apply only the founder-accepted
  // subset of the proposed patch. Without overrides the full patch applies.
  let effective = p.patch as InvestorPatch;
  if (acceptedFields) {
    const accepted = new Set(acceptedFields);
    effective = Object.fromEntries(
      Object.entries(p.patch).filter(([key]) => accepted.has(key)),
    ) as InvestorPatch;
    if (Object.keys(effective).length === 0) return `Updated investor #${p.id} (no fields accepted).`;
  }
  db.update(investors)
    .set({ ...effective, updatedAt: nowIso() })
    .where(eq(investors.id, p.id))
    .run();
  syncProfile(p.id);
  return `Updated investor #${p.id}.`;
}

export const investorsAddHandler: ProposalHandler<InvestorAdd> = {
  kind: "investors.add",
  label: "New investor",
  schema: InvestorAddSchema,
  apply: applyAdd,
  duplicateOf: (p): DuplicateOf | undefined => {
    const d = p.possibleDuplicate;
    if (!d || typeof d.investorId !== "number" || typeof d.investorName !== "string") return undefined;
    return { id: d.investorId, name: d.investorName, similarity: d.similarity ?? 0 };
  },
};

export const investorsUpdateHandler: ProposalHandler<InvestorUpdate> = {
  kind: "investors.update",
  label: "Investor update",
  schema: InvestorUpdateSchema,
  apply: (p, ctx) => applyUpdate(p, ctx.overrides?.acceptedFields),
  // Enrichment writes carry web sources — the agent researched them via Exa.
  provenance: (p) => {
    const patch = p.patch ?? {};
    return "whyFit" in patch || "sources" in patch || "talkingPoints" in patch ? "exa" : null;
  },
  changes: (p) => {
    const current =
      p.id == null
        ? undefined
        : (db.select().from(investors).where(eq(investors.id, p.id)).get() as
            | Record<string, unknown>
            | undefined);
    return diffPatch(p.patch ?? {}, current);
  },
  touchedUpdatedAt: (p) =>
    p.id == null
      ? null
      : db.select().from(investors).where(eq(investors.id, p.id)).get()?.updatedAt ?? null,
  investorId: (p) => p.id ?? null,
};
