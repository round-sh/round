import { z } from "zod";

import { db } from "../../../../db";
import { objections } from "../../../../db/schema";
import { syncProfile } from "../shared";
import type { ProposalHandler } from "../types";

/** `objections.add` — record a concern raised by an investor. */

const ObjectionAddSchema = z.object({
  objection: z.object({
    detail: z.string().min(1),
    investorId: z.number().nullish(),
    meetingId: z.number().nullish(),
    category: z.string().nullish(),
  }),
});
type ObjectionAdd = z.infer<typeof ObjectionAddSchema>;

export const objectionsAddHandler: ProposalHandler<ObjectionAdd> = {
  kind: "objections.add",
  label: "Objection",
  schema: ObjectionAddSchema,
  apply: (p) => {
    const investorId = p.objection.investorId ?? null;
    const [created] = db
      .insert(objections)
      .values({
        detail: p.objection.detail,
        investorId,
        meetingId: p.objection.meetingId ?? null,
        category: p.objection.category ?? null,
      })
      .returning({ id: objections.id })
      .all();
    if (investorId) syncProfile(investorId);
    return `Recorded objection #${created.id}.`;
  },
  investorId: (p) => p.objection?.investorId ?? null,
};
