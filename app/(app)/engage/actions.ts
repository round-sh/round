"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db } from "@/db";
import {
  communications,
  investors,
  outreachDrafts,
  tasks,
  xInteractions,
  xPosts,
  xTopics,
} from "@/db/schema";
import { generateXPostIdea, generateXReply, type ReplyAngle } from "@/lib/ai/x-engagement";
import { synthesizeAndStoreTopics } from "@/lib/engage/topics";
import { syncTwitter } from "@/lib/twitter/sync";

/** Result of a draft request — angles is null when AI is unavailable (open-on-X fallback). */
export type DraftResult = { ok: boolean; angles?: ReplyAngle[] | null; error?: string };
/** Result of a mutating action — `url` is an X deep link to open when present. */
export type EngageResult = { ok: boolean; url?: string; error?: string };
/** Result of an on-demand feed pull — counts to confirm what the sync did. */
export type SyncResult = { ok: boolean; scanned?: number; reciprocity?: number; readsUsed?: number; error?: string };

/**
 * Pull a fresh batch from X on demand — the in-app equivalent of `round twitter
 * sync`. The desktop auto-sync scheduler only runs inside the packaged app
 * (gated on ROUND_DESKTOP), so this is how the feed refreshes during `pnpm dev`
 * and from the browser. Incremental + budget-guarded, so it's cheap to call.
 * Surfaces the sync's `skipped` reason (e.g. no token) as an error.
 */
export async function runSync(): Promise<SyncResult> {
  try {
    const report = await syncTwitter({});
    if (report.skipped) return { ok: false, error: report.skipped };
    revalidatePath("/engage");
    return { ok: true, scanned: report.scanned, reciprocity: report.reciprocityFound, readsUsed: report.readsUsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Sync failed." };
  }
}

/** Build the X composer deep link to reply to a post with prefilled text. */
function replyIntent(postId: string, text: string): string {
  return `https://x.com/intent/post?in_reply_to=${postId}&text=${encodeURIComponent(text)}`;
}

/**
 * Draft 2–3 founder-voice reply angles for a post. Pure generation — nothing is
 * logged until the founder approves one (logEngagement). Returns angles: null
 * when ANTHROPIC_API_KEY is unset so the card falls back to open-on-X.
 */
export async function draftReply(postId: string, instruction?: string): Promise<DraftResult> {
  const post = db.select().from(xPosts).where(eq(xPosts.postId, postId)).get();
  if (!post) return { ok: false, error: "Post not found." };
  const inv =
    post.investorId != null
      ? db.select().from(investors).where(eq(investors.id, post.investorId)).get() ?? null
      : null;

  try {
    const angles = await generateXReply({
      postText: post.text ?? "",
      authorName: post.authorName,
      authorHandle: post.authorHandle,
      investor: inv,
      instruction,
      judgeAngle: post.judgeAngle ?? undefined,
    });
    return { ok: true, angles };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Draft failed." };
  }
}

/**
 * Log an approved reply as a touch and hand back the X composer link. Writes an
 * outreach draft (the copy), a communications row for the investor timeline (the
 * warmth-ledger touch), advances lastContactAt, and marks the post engaged.
 */
export async function logEngagement(postId: string, body: string): Promise<EngageResult> {
  const text = body.trim();
  if (!text) return { ok: false, error: "Nothing to post." };
  const post = db.select().from(xPosts).where(eq(xPosts.postId, postId)).get();
  if (!post) return { ok: false, error: "Post not found." };
  const now = new Date().toISOString();

  db.insert(outreachDrafts)
    .values({ investorId: post.investorId, kind: "x-reply", subject: "X reply", body: text, status: "sent" })
    .run();

  if (post.investorId != null) {
    db.insert(communications)
      .values({
        investorId: post.investorId,
        direction: "outbound",
        subject: "X reply",
        snippet: text.slice(0, 140),
        date: now,
        source: "xfeed",
        externalId: `xreply:${postId}`,
      })
      .onConflictDoNothing()
      .run();
    db.update(investors).set({ lastContactAt: now }).where(eq(investors.id, post.investorId)).run();
  }

  db.update(xPosts)
    .set({ state: "engaged", engagementType: "reply", engagedAt: now })
    .where(eq(xPosts.postId, postId))
    .run();
  revalidatePath("/engage");
  return { ok: true, url: replyIntent(postId, text) };
}

/**
 * Manually mark a post engaged — for when the founder replied (or quoted) it
 * DIRECTLY on X, outside the in-app draft flow. Records the same touch
 * logEngagement does (investor timeline + lastContactAt + post state) minus the
 * drafted copy, so the warmth ledger and the post's "Replied" badge both reflect
 * it. Idempotent on the (source, externalId) touch via onConflictDoNothing, so
 * marking a post you already drafted-and-posted won't double-log.
 */
export async function markEngaged(
  postId: string,
  kind: "reply" | "quote" = "reply",
): Promise<EngageResult> {
  const post = db.select().from(xPosts).where(eq(xPosts.postId, postId)).get();
  if (!post) return { ok: false, error: "Post not found." };
  const now = new Date().toISOString();

  db.update(xPosts)
    .set({ state: "engaged", engagementType: kind, engagedAt: now })
    .where(eq(xPosts.postId, postId))
    .run();

  if (post.investorId != null) {
    db.insert(communications)
      .values({
        investorId: post.investorId,
        direction: "outbound",
        subject: `X ${kind}`,
        snippet: (post.text ?? "").slice(0, 140),
        date: now,
        source: "xfeed",
        externalId: `x${kind}:${postId}`,
      })
      .onConflictDoNothing()
      .run();
    db.update(investors).set({ lastContactAt: now }).where(eq(investors.id, post.investorId)).run();
  }

  revalidatePath("/engage");
  return { ok: true };
}

/**
 * Quick-like a post. The token is read-only, so we open X's like intent (one
 * confirmation) AND record the like as a touch — so the warmth ledger knows you
 * engaged even though the like itself happens on X.
 */
export async function likePost(postId: string): Promise<EngageResult> {
  const post = db.select().from(xPosts).where(eq(xPosts.postId, postId)).get();
  if (!post) return { ok: false, error: "Post not found." };
  const now = new Date().toISOString();

  db.update(xPosts)
    .set({ state: "engaged", engagementType: "like", engagedAt: now })
    .where(eq(xPosts.postId, postId))
    .run();

  if (post.investorId != null) {
    db.insert(communications)
      .values({
        investorId: post.investorId,
        direction: "outbound",
        subject: "X like",
        snippet: (post.text ?? "").slice(0, 140),
        date: now,
        source: "xfeed",
        externalId: `xlike:${postId}`,
      })
      .onConflictDoNothing()
      .run();
    db.update(investors).set({ lastContactAt: now }).where(eq(investors.id, post.investorId)).run();
  }

  revalidatePath("/engage");
  return { ok: true, url: `https://x.com/intent/like?tweet_id=${postId}` };
}

/**
 * The warmth-loop payoff: when an investor replies back (conversation is live),
 * turn it into the next concrete move — a pinned task to ask for the meeting.
 */
export async function askForMeeting(investorId: number): Promise<EngageResult> {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: "Investor not found." };
  db.insert(tasks)
    .values({
      investorId,
      text: `Ask ${inv.name} for a meeting — your X conversation is live`,
      dueAt: new Date().toISOString(),
      pinned: true,
    })
    .run();
  revalidatePath("/engage");
  revalidatePath("/crm/tasks");
  return { ok: true };
}

/** Dismiss a post — it never resurfaces (the ranker's novelty gate respects this). */
export async function dismissPost(postId: string): Promise<EngageResult> {
  db.update(xPosts).set({ state: "dismissed" }).where(eq(xPosts.postId, postId)).run();
  revalidatePath("/engage");
  return { ok: true };
}

/** Mark a post seen (e.g. opened on X) so it drops out of the active briefing. */
export async function markPostSeen(postId: string): Promise<EngageResult> {
  db.update(xPosts)
    .set({ state: "seen" })
    .where(eq(xPosts.postId, postId))
    .run();
  revalidatePath("/engage");
  return { ok: true };
}

/** Clear a reciprocity event once the founder has acted on (or dismissed) it. */
export async function clearReciprocity(id: number): Promise<EngageResult> {
  db.update(xInteractions).set({ state: "acted" }).where(eq(xInteractions.id, id)).run();
  revalidatePath("/engage");
  return { ok: true };
}

/**
 * Generate an original post idea (optionally sparked by a post) and save it as a
 * draft so it shows in "Worth writing about". Needs ANTHROPIC_API_KEY.
 */
export async function generatePostIdea(seedPostId?: string): Promise<EngageResult> {
  let seedText: string | undefined;
  if (seedPostId) {
    const post = db.select().from(xPosts).where(eq(xPosts.postId, seedPostId)).get();
    seedText = post?.text ?? undefined;
  }
  try {
    const idea = await generateXPostIdea({ seedText });
    if (!idea) return { ok: false, error: "Post drafting needs ANTHROPIC_API_KEY." };
    db.insert(outreachDrafts)
      .values({ kind: "x-post", subject: idea.hook.slice(0, 120), body: idea.body, status: "draft" })
      .run();
    revalidatePath("/engage");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Drafting failed." };
  }
}

/** Remove a single trending topic you're not interested in (until the next refresh). */
export async function dismissTopic(id: number): Promise<EngageResult> {
  db.delete(xTopics).where(eq(xTopics.id, id)).run();
  revalidatePath("/engage");
  return { ok: true };
}

/** Force a fresh synthesis of the trending topics (bypasses the throttle). */
export async function refreshTopics(): Promise<EngageResult> {
  try {
    const n = await synthesizeAndStoreTopics({ force: true });
    if (n <= 0) return { ok: false, error: "Couldn't refresh — needs cached posts and ANTHROPIC_API_KEY." };
    revalidatePath("/engage");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Refresh failed." };
  }
}

/** Confirm a post idea was posted — clears it from "Worth writing about". */
export async function markIdeaPosted(id: number): Promise<EngageResult> {
  db.update(outreachDrafts).set({ status: "posted" }).where(eq(outreachDrafts.id, id)).run();
  revalidatePath("/engage");
  return { ok: true };
}

/** Dismiss a post idea you don't want — clears it from "Worth writing about". */
export async function dismissIdea(id: number): Promise<EngageResult> {
  db.update(outreachDrafts).set({ status: "dismissed" }).where(eq(outreachDrafts.id, id)).run();
  revalidatePath("/engage");
  return { ok: true };
}

/**
 * Draft a founder-voice post about a trending topic (from the curated list). The
 * idea lands in "Worth writing about". Needs ANTHROPIC_API_KEY.
 */
export async function draftTopicPost(title: string, summary: string): Promise<EngageResult> {
  try {
    const idea = await generateXPostIdea({ topic: `${title}: ${summary}`.slice(0, 400) });
    if (!idea) return { ok: false, error: "Post drafting needs ANTHROPIC_API_KEY." };
    db.insert(outreachDrafts)
      .values({ kind: "x-post", subject: idea.hook.slice(0, 120), body: idea.body, status: "draft" })
      .run();
    revalidatePath("/engage");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Drafting failed." };
  }
}
