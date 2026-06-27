import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../../../db";
import { xTrackedAuthors } from "../../../../db/schema";
import { number } from "../../../format";
import type { ProposalChange, ProposalHandler } from "../types";

/**
 * `engage.track-author` — add a discovered industry voice to the tracked-authors
 * table so the next sync pulls their posts into the feed. Idempotent on the
 * unique handle index; a re-plan must not queue a second proposal for a handle
 * already waiting (dedupeKey) or already tracked (skipIfExists).
 */

const TrackAuthorSchema = z.object({
  author: z
    .object({
      handle: z.string().min(1),
      name: z.string().nullish(),
      bio: z.string().nullish(),
      why: z.string().nullish(),
      category: z.string().nullish(),
      followerCount: z.number().nullish(),
      source: z.string().nullish(),
    })
    .passthrough(),
});
type TrackAuthor = z.infer<typeof TrackAuthorSchema>;

/** Normalize a handle the way both apply and dedup compare it. */
function normHandle(handle: string): string {
  return handle.trim().toLowerCase().replace(/^@/, "");
}

export const engageTrackAuthorHandler: ProposalHandler<TrackAuthor> = {
  kind: "engage.track-author",
  label: "Track X voice",
  schema: TrackAuthorSchema,
  apply: (p) => {
    const handle = normHandle(p.author.handle);
    if (!handle) throw new Error("engage.track-author requires author.handle");
    db.insert(xTrackedAuthors)
      .values({
        handle,
        name: p.author.name ?? null,
        bio: p.author.bio ?? null,
        category: p.author.category ?? "voice",
        followerCount: typeof p.author.followerCount === "number" ? p.author.followerCount : null,
        source: p.author.source ?? "discovered",
      })
      .onConflictDoNothing()
      .run();
    return `Now tracking @${handle}.`;
  },
  dedupeKey: (p) => {
    const handle = typeof p.author?.handle === "string" ? p.author.handle.toLowerCase() : null;
    return handle || null;
  },
  // Already tracked in the live table — nothing to propose (sentinel id -1).
  skipIfExists: (p) => {
    const handle = typeof p.author?.handle === "string" ? p.author.handle.toLowerCase() : null;
    if (!handle) return null;
    const existing = db
      .select({ handle: xTrackedAuthors.handle })
      .from(xTrackedAuthors)
      .where(eq(xTrackedAuthors.handle, handle))
      .get();
    return existing ? -1 : null;
  },
  changes: (p): ProposalChange[] => {
    const a = p.author ?? ({} as TrackAuthor["author"]);
    const rows: ProposalChange[] = [{ field: "Handle", before: "—", after: `@${a.handle ?? ""}` }];
    if (a.name) rows.push({ field: "Name", before: "—", after: String(a.name) });
    if (a.why) rows.push({ field: "Why", before: "—", after: String(a.why) });
    if (typeof a.followerCount === "number")
      rows.push({ field: "Followers", before: "—", after: number(a.followerCount) });
    return rows;
  },
};
