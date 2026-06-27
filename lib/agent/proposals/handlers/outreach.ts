import { z } from "zod";

import { db } from "../../../../db";
import { outreachDrafts } from "../../../../db/schema";
import type { ProposalHandler } from "../types";

/** `outreach.draft` — save a drafted email/message for the founder to send. */

const OutreachDraftSchema = z.object({
  draft: z
    .object({
      investorId: z.number().nullish(),
      kind: z.string().nullish(),
      subject: z.string().nullish(),
      body: z.string().nullish(),
      filePath: z.string().nullish(),
    })
    .passthrough(),
});
type OutreachDraft = z.infer<typeof OutreachDraftSchema>;

export const outreachDraftHandler: ProposalHandler<OutreachDraft> = {
  kind: "outreach.draft",
  label: "Outreach draft",
  schema: OutreachDraftSchema,
  apply: (p) => {
    const [created] = db
      .insert(outreachDrafts)
      .values({
        investorId: p.draft.investorId ?? null,
        kind: p.draft.kind ?? null,
        subject: p.draft.subject ?? null,
        body: p.draft.body ?? null,
        filePath: p.draft.filePath ?? null,
      })
      .returning({ id: outreachDrafts.id })
      .all();
    return `Saved outreach draft #${created.id}.`;
  },
  investorId: (p) => p.draft?.investorId ?? null,
};
