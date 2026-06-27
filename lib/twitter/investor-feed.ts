import { and, eq, gte, inArray } from "drizzle-orm";

import { db } from "../../db";
import { contacts, investors, xPosts, xReadUsage } from "../../db/schema";
import { investorSignalState } from "../crm/signals";
import { normalizeHandle } from "../integrations/match";
import {
  getOwnTweets,
  hasTwitterKey,
  lookupUsers,
  ReadBudget,
  type XPostData,
} from "./client";
import { readEngageConfig } from "./config";
import { classifyIntent } from "./intent";
import { scorePost } from "./rank";

/**
 * Per-investor X feed — an active, on-demand pull of one investor's world.
 *
 * Where the Engage sync (lib/twitter/sync.ts) pulls List/search timelines for the
 * whole tracked universe, this pulls ONE investor and its people: the firm's own
 * handle PLUS every contact's handle (a fund and its partners are one feed). Each
 * handle's recent timeline is fetched, scored with the same deterministic ranker
 * (so the chips + ordering match Engage), and cached into the shared `xPosts`
 * table keyed by `investorId` — so the investor sheet, the warmth ledger, and the
 * Engage feed all read the same rows.
 *
 * Cost-aware like the rest of the X layer: it draws from the SAME monthly read
 * ledger (xReadUsage) and stops once the cap is hit. Read-only — nothing is ever
 * written back to X. Retweets are excluded (we pay for what they SAY and engage,
 * not what they amplify); replies are kept (a reply is "engaged with").
 */

/** Bound the cost of a single pull — the firm plus its most relevant people. */
const MAX_HANDLES = 12;

/** Tags rows pulled here so they're distinguishable from the Engage List sync. */
const FEED_SOURCE = "investor-feed";

export type InvestorFeedReport = {
  ok: boolean;
  error?: string;
  /** Handles actually pulled (resolved to a live X user), org first. */
  handles: string[];
  /** Posts fetched across all handles this run. */
  scanned: number;
  /** Rows newly added to the cache (not seen before). */
  added: number;
  /** Budget ran out mid-pull — some handles may be incomplete. */
  truncated: boolean;
  readsUsed: number;
  budgetRemaining: number;
};

function postUrl(handle: string | null, id: string): string | null {
  return handle ? `https://x.com/${handle}/status/${id}` : null;
}

export async function syncInvestorFeed(investorId: number): Promise<InvestorFeedReport> {
  const base: InvestorFeedReport = {
    ok: false,
    handles: [],
    scanned: 0,
    added: 0,
    truncated: false,
    readsUsed: 0,
    budgetRemaining: 0,
  };

  if (!hasTwitterKey()) {
    return { ...base, error: "X_API_BEARER_TOKEN is not set — add it to .env.local to pull the feed." };
  }

  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ...base, error: `Investor #${investorId} not found.` };

  // --- Collect org + contact handles (the "fund + its people" consolidation).
  // Org handle leads, then contacts in their natural order; de-duped, capped. ---
  const contactRows = db.select().from(contacts).where(eq(contacts.investorId, investorId)).all();
  const handleList: string[] = [];
  const seen = new Set<string>();
  for (const raw of [inv.xHandle, ...contactRows.map((c) => c.xHandle)]) {
    const h = normalizeHandle(raw);
    if (!h || seen.has(h)) continue;
    seen.add(h);
    handleList.push(h);
    if (handleList.length >= MAX_HANDLES) break;
  }
  if (handleList.length === 0) {
    return {
      ...base,
      error: "No X handle on this investor or its contacts — add one to pull their feed.",
    };
  }

  const cfg = readEngageConfig();
  const now = Date.now();
  const nowDate = new Date(now);
  const nowIso = nowDate.toISOString();
  const yearMonth = nowIso.slice(0, 7);
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();

  // --- Budget: shared monthly cap with the Engage sync (X is pay-per-read). ---
  const usageRow = db.select().from(xReadUsage).where(eq(xReadUsage.yearMonth, yearMonth)).get();
  const usedThisMonth = usageRow?.readsUsed ?? 0;
  const cap = cfg.monthlyReadBudget;
  const budget = new ReadBudget(Math.max(0, cap - usedThisMonth));

  // --- Resolve handles → numeric ids + follower baselines (cheap owned read). ---
  let users;
  try {
    users = await lookupUsers(handleList);
  } catch (err) {
    return { ...base, handles: handleList, error: err instanceof Error ? err.message : String(err) };
  }
  const userByHandle = new Map(users.map((u) => [normalizeHandle(u.username), u]));

  // Over-engagement damp: how many times the founder already engaged each handle
  // in the last 7d (mirrors the Engage sync's signal).
  const engagedRows = db
    .select({ handle: xPosts.authorHandle })
    .from(xPosts)
    .where(and(eq(xPosts.state, "engaged"), gte(xPosts.fetchedAt, weekAgo)))
    .all();
  const engagedThisWeek = new Map<string, number>();
  for (const r of engagedRows) {
    const h = normalizeHandle(r.handle);
    if (h) engagedThisWeek.set(h, (engagedThisWeek.get(h) ?? 0) + 1);
  }

  const investorAge = investorSignalState(inv, nowDate).ageDot;

  // --- Pull each handle's recent timeline (originals + replies, no retweets). ---
  const fetched: XPostData[] = [];
  const pulled: string[] = [];
  for (const h of handleList) {
    const u = userByHandle.get(h);
    if (!u) continue; // handle didn't resolve (typo / suspended / renamed)
    if (!budget.canRead()) {
      budget.truncated = true;
      break;
    }
    let posts: XPostData[];
    try {
      posts = await getOwnTweets(u.id, budget, { maxPages: 1, exclude: "retweets" });
    } catch {
      continue; // one bad handle shouldn't sink the whole pull
    }
    pulled.push(h);
    fetched.push(...posts);
  }

  // Existing rows → preserve the founder's read/dismiss state on upsert, and
  // count only genuinely new posts as "added".
  const ids = fetched.map((p) => p.id);
  const existingState = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 400) {
    const rows = db
      .select({ postId: xPosts.postId, state: xPosts.state })
      .from(xPosts)
      .where(inArray(xPosts.postId, ids.slice(i, i + 400)))
      .all();
    for (const r of rows) existingState.set(r.postId, r.state);
  }

  // --- Score + cache each post (same ranker as Engage, so chips + order match). ---
  let added = 0;
  for (const p of fetched) {
    const handle = normalizeHandle(p.authorHandle);
    const u = userByHandle.get(handle);
    const isNew = !existingState.has(p.id);
    const intent = classifyIntent(p.text);

    const result = scorePost({
      post: {
        likeCount: p.metrics.like,
        replyCount: p.metrics.reply,
        repostCount: p.metrics.repost,
        quoteCount: p.metrics.quote,
        createdAt: p.createdAt,
        isReply: p.isReply,
        isQuote: p.isQuote,
        lang: p.lang,
        text: p.text,
        intent,
      },
      // Org + its people are all "investor" authors for this investor's feed.
      category: "investor",
      tier: inv.tier ?? null,
      starred: inv.starred,
      followerCount: u?.followers ?? null,
      avgEngagement: null,
      authorEngagedYouRecently: false,
      investorAge,
      sectorTerms: cfg.sectorTerms,
      engagedThisWeek: engagedThisWeek.get(handle) ?? 0,
      alreadySeen: existingState.get(p.id) === "dismissed",
      now,
    });

    const values = {
      postId: p.id,
      authorId: p.authorId,
      authorHandle: p.authorHandle,
      authorName: p.authorName,
      text: p.text,
      lang: p.lang,
      url: postUrl(p.authorHandle, p.id),
      createdAt: p.createdAt,
      likeCount: p.metrics.like,
      replyCount: p.metrics.reply,
      repostCount: p.metrics.repost,
      quoteCount: p.metrics.quote,
      impressionCount: p.metrics.impression ?? null,
      links: JSON.stringify(p.links),
      conversationId: p.conversationId,
      isReply: p.isReply,
      isQuote: p.isQuote,
      investorId,
      authorRef: null,
      intent,
      signalScore: result.score,
      velocity: result.velocity,
      reasons: JSON.stringify(result.reasons),
      scoredAt: nowIso,
      source: FEED_SOURCE,
    };

    db.insert(xPosts)
      .values(values)
      .onConflictDoUpdate({
        target: xPosts.postId,
        // Refresh metrics + score; PRESERVE `state` and `source` (a post first
        // seen via the Engage List sync keeps its origin tag).
        set: {
          likeCount: values.likeCount,
          replyCount: values.replyCount,
          repostCount: values.repostCount,
          quoteCount: values.quoteCount,
          impressionCount: values.impressionCount,
          signalScore: values.signalScore,
          velocity: values.velocity,
          reasons: values.reasons,
          intent: values.intent,
          investorId: values.investorId,
          scoredAt: values.scoredAt,
          fetchedAt: nowIso,
        },
      })
      .run();
    if (isNew) added += 1;
  }

  // --- Persist the shared monthly read ledger. ---
  db.insert(xReadUsage)
    .values({ yearMonth, readsUsed: usedThisMonth + budget.used, lastSyncAt: nowIso })
    .onConflictDoUpdate({
      target: xReadUsage.yearMonth,
      set: { readsUsed: usedThisMonth + budget.used, lastSyncAt: nowIso },
    })
    .run();

  return {
    ok: true,
    handles: pulled,
    scanned: fetched.length,
    added,
    truncated: budget.truncated,
    readsUsed: budget.used,
    budgetRemaining: Math.max(0, cap - usedThisMonth - budget.used),
  };
}
