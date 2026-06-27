import { desc, inArray } from "drizzle-orm";

import { db } from "../../db";
import { xPosts, xTopics } from "../../db/schema";
import { hasAnthropicKey } from "../ai/anthropic";
import { synthesizeTopics } from "../ai/x-topics";

/**
 * Synthesize + store the curated "Trending topics" snapshot (fully replaces the
 * xTopics table). Token cost only — no X reads — so it's safe to trigger on
 * demand (the Engage "Refresh" button) as well as from the sync.
 *
 * Returns: the number of topics written; -1 when skipped by the throttle; 0 when
 * there's nothing to do (no key, or too few posts).
 */

const THROTTLE_MS = 2 * 3_600_000;
const WINDOW_MS = 5 * 86_400_000;

export async function synthesizeAndStoreTopics(opts: { force?: boolean } = {}): Promise<number> {
  if (!hasAnthropicKey()) return 0;
  const now = Date.now();

  if (!opts.force) {
    const last = db
      .select({ computedAt: xTopics.computedAt })
      .from(xTopics)
      .orderBy(desc(xTopics.computedAt))
      .limit(1)
      .get()?.computedAt;
    if (last && now - Date.parse(last) <= THROTTLE_MS) return -1;
  }

  const corpus = db
    .select()
    .from(xPosts)
    .where(inArray(xPosts.state, ["new", "seen"]))
    .orderBy(desc(xPosts.createdAt))
    .limit(100)
    .all()
    .filter((p) => p.text && p.createdAt && now - Date.parse(p.createdAt) <= WINDOW_MS);
  if (corpus.length < 5) return 0;

  const topics = await synthesizeTopics(
    corpus.map((p, i) => ({
      index: i,
      handle: p.authorHandle,
      isInvestor: p.investorId != null,
      text: p.text ?? "",
    })),
  );
  if (topics.length === 0) return 0;

  const computedIso = new Date(now).toISOString();
  db.delete(xTopics).run();
  topics.forEach((t, rank) => {
    const postIds = t.postIndices.map((idx) => corpus[idx]?.postId).filter((id): id is string => Boolean(id));
    db.insert(xTopics)
      .values({
        title: t.title,
        summary: t.summary,
        angle: t.angle,
        postIds: JSON.stringify(postIds),
        rank,
        computedAt: computedIso,
      })
      .run();
  });
  return topics.length;
}
