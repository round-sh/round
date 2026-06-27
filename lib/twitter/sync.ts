import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";

import { db } from "../../db";
import {
  communications,
  contacts,
  investors,
  xInteractions,
  xPosts,
  xReadUsage,
  xSyncCursors,
  xTrackedAuthors,
  xTrackedTopics,
  type Investor,
} from "../../db/schema";
import { hasAnthropicKey } from "../ai/anthropic";
import { judgePosts } from "../ai/x-judge";
import { investorBlock } from "../ai/talking-points";
import { createProposal } from "../agent/proposals";
import { buildEngageBrief } from "../engage/brief";
import { synthesizeAndStoreTopics } from "../engage/topics";
import { investorSignalState } from "../crm/signals";
import { buildInvestorIndex, normalizeHandle } from "../integrations/match";
import { planXAcquisition } from "./plan";
import {
  getListTweets,
  getOwnMentions,
  getOwnTweets,
  hasTwitterKey,
  lookupUsers,
  ReadBudget,
  searchRecent,
  type XPostData,
} from "./client";
import { readEngageConfig } from "./config";
import { classifyIntent } from "./intent";
import { scorePost, type RankInput, type WhyReason } from "./rank";

/**
 * X → workspace sync for the Engage feed. Mirrors the Granola/Cal.com/MatCap
 * connectors (fetch → match → upsert), with two differences X forces: a monthly
 * read-budget guard (X is pay-per-read) and a ranked, stateful post cache rather
 * than meeting/communication proposals.
 *
 * Phase 1 (this file) proves cost + ranking: it pulls reciprocity (mentions) and
 * posts (List timelines, or `from:` search when no List is configured yet),
 * matches authors to CRM investors by handle, scores everything deterministically
 * (lib/twitter/rank.ts), and caches it. It does NOT yet queue engagement
 * proposals — that's Phase 2. `dryRun` skips the cache writes for a clean preview
 * but still records the reads actually spent (budget stays honest).
 *
 * Nothing is ever written back to X — the token is app-only/read.
 */

export type TwitterSyncOptions = {
  dryRun?: boolean;
  /** Enable budget-gated topic search this run (overrides config.topicSearch). */
  topics?: boolean;
  /** Override the monthly read budget for this run. */
  budgetOverride?: number;
};

export type RankedPostPreview = {
  handle: string | null;
  name: string | null;
  isInvestor: boolean;
  intent: string | null;
  score: number;
  reasons: WhyReason[];
  text: string;
  url: string | null;
};

export type TwitterSyncReport = {
  scanned: number;
  reciprocityFound: number;
  judged: number;
  readsUsed: number;
  budgetRemaining: number;
  truncated: boolean;
  topPosts: RankedPostPreview[];
  /** Set when the run couldn't do meaningful work (no token, no handle, etc.). */
  skipped?: string;
};

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function postUrl(handle: string | null, id: string): string | null {
  return handle ? `https://x.com/${handle}/status/${id}` : null;
}

/** Incremental-sync watermark for a source key — the newest post id seen last run. */
function getCursor(key: string): string | undefined {
  return (
    db.select({ sinceId: xSyncCursors.sinceId }).from(xSyncCursors).where(eq(xSyncCursors.key, key)).get()
      ?.sinceId ?? undefined
  );
}

/** Advance a watermark to the newest id just seen (skips when nothing new). */
function setCursor(key: string, newestId: string | undefined, nowIso: string): void {
  if (!newestId) return;
  db.insert(xSyncCursors)
    .values({ key, sinceId: newestId, updatedAt: nowIso })
    .onConflictDoUpdate({ target: xSyncCursors.key, set: { sinceId: newestId, updatedAt: nowIso } })
    .run();
}

/** Newest id across a set of reverse-chronological pulls (snowflake ids compare as BigInt). */
function newestId(...ids: (string | undefined)[]): string | undefined {
  let best: string | undefined;
  for (const id of ids) {
    if (!id) continue;
    try {
      if (!best || BigInt(id) > BigInt(best)) best = id;
    } catch {
      /* non-numeric id — ignore */
    }
  }
  return best;
}

export async function syncTwitter(opts: TwitterSyncOptions = {}): Promise<TwitterSyncReport> {
  const { dryRun = false } = opts;
  const empty: TwitterSyncReport = {
    scanned: 0,
    reciprocityFound: 0,
    judged: 0,
    readsUsed: 0,
    budgetRemaining: 0,
    truncated: false,
    topPosts: [],
  };

  if (!hasTwitterKey()) return { ...empty, skipped: "X_API_BEARER_TOKEN is not set" };

  const cfg = readEngageConfig();
  const now = Date.now();
  const nowDate = new Date(now);
  const yearMonth = nowDate.toISOString().slice(0, 7);
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();

  // --- Budget: remaining = monthly cap − already used this calendar month. ---
  const usageRow = db.select().from(xReadUsage).where(eq(xReadUsage.yearMonth, yearMonth)).get();
  const usedThisMonth = usageRow?.readsUsed ?? 0;
  const cap = opts.budgetOverride ?? cfg.monthlyReadBudget;
  const budget = new ReadBudget(Math.max(0, cap - usedThisMonth));

  // --- Load CRM + tracked authors; build the handle→investor index. ---
  const investorRows = db.select().from(investors).all();
  const contactRows = db.select().from(contacts).all();
  const index = buildInvestorIndex(investorRows, contactRows);
  const investorById = new Map<number, Investor>(investorRows.map((r) => [r.id, r]));

  // Auto-seed starred investors into the tracked-authors table (source
  // starred-investor) so the core target-investor feed needs zero config.
  if (!dryRun) {
    for (const inv of investorRows) {
      const handle = normalizeHandle(inv.xHandle);
      if (inv.starred && handle) {
        db.insert(xTrackedAuthors)
          .values({ handle, name: inv.name, category: "investor", source: "starred-investor" })
          .onConflictDoNothing()
          .run();
      }
    }
  }

  const trackedRows = db.select().from(xTrackedAuthors).where(eq(xTrackedAuthors.muted, false)).all();
  const trackedByHandle = new Map(trackedRows.map((a) => [normalizeHandle(a.handle), a]));

  // How many times the founder has already engaged each author in the last 7d
  // (over-engagement damp). Empty until Phase 2 logs engagements.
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

  // --- Reciprocity: the founder's mentions (cheap owned reads). ---
  const reciprocityHandles = new Set<string>();
  let reciprocityFound = 0;
  if (cfg.selfHandle) {
    const self = await lookupUsers([cfg.selfHandle]);
    const selfId = self[0]?.id ?? null;
    if (selfId) {
      const mentions = await getOwnMentions(selfId, budget, { sinceId: getCursor("mentions"), maxPages: 1 });
      if (!dryRun) setCursor("mentions", mentions[0]?.id, nowDate.toISOString());
      for (const m of mentions) {
        const handle = normalizeHandle(m.authorHandle);
        if (handle) reciprocityHandles.add(handle);
        reciprocityFound += 1;
        if (dryRun) continue;
        const type = m.isReply ? "reply" : "mention";
        db.insert(xInteractions)
          .values({
            authorHandle: m.authorHandle,
            authorId: m.authorId,
            authorName: m.authorName,
            investorId: index.handles.get(handle) ?? null,
            type,
            postId: m.id,
            text: m.text,
            url: postUrl(m.authorHandle, m.id),
            createdAt: m.createdAt,
            externalKey: `${type}:${m.id}`,
          })
          .onConflictDoNothing()
          .run();
      }

      // Confirm engagement from the founder's OWN timeline (owned reads): a reply
      // or quote whose parent is a post we cached proves they engaged it — even
      // when they did it directly on X, not through Engage.
      if (!dryRun) {
        const own = await getOwnTweets(selfId, budget, { sinceId: getCursor("own"), maxPages: 1 });
        setCursor("own", own[0]?.id, nowDate.toISOString());
        for (const t of own) {
          const parentId = t.repliedToId ?? t.quotedId;
          if (!parentId) continue;
          const target = db.select().from(xPosts).where(eq(xPosts.postId, parentId)).get();
          if (!target || target.state === "engaged") continue;
          const type = t.isQuote ? "quote" : "reply";
          const at = t.createdAt ?? nowDate.toISOString();
          db.update(xPosts)
            .set({ state: "engaged", engagementType: type, engagedAt: at })
            .where(eq(xPosts.postId, parentId))
            .run();
          if (target.investorId != null) {
            db.insert(communications)
              .values({
                investorId: target.investorId,
                direction: "outbound",
                subject: `X ${type}`,
                snippet: (t.text ?? "").slice(0, 140),
                date: at,
                source: "xfeed",
                externalId: `xself:${t.id}`,
              })
              .onConflictDoNothing()
              .run();
            db.update(investors).set({ lastContactAt: at }).where(eq(investors.id, target.investorId)).run();
          }
        }
      }
    }
  }

  // --- Acquisition planning (LLM, no X reads): refresh planner-authored topic
  // queries from the founder brief and PROPOSE relevant industry voices to track.
  // Throttled; gated on the Anthropic key + discovery config. The planned topics
  // written here are picked up by the topic search below in this SAME sync. This
  // is the fix for a CRM-echo feed — it pulls what the SPACE is discussing, not
  // just what the founder's own investors happened to tweet. ---
  const PLAN_THROTTLE_MS = 6 * 3_600_000;
  if (!dryRun && cfg.discovery && hasAnthropicKey()) {
    const lastPlan = getCursor("plan:acquisition");
    const due = opts.topics || !lastPlan || now - Date.parse(lastPlan) > PLAN_THROTTLE_MS;
    if (due) {
      try {
        const plan = await planXAcquisition(buildEngageBrief());
        // Replace prior planner-authored topics; never touch manual ones.
        db.delete(xTrackedTopics).where(eq(xTrackedTopics.source, "planned")).run();
        for (const t of plan.topicQueries) {
          db.insert(xTrackedTopics)
            .values({ label: t.label, query: t.query, enabled: true, source: "planned" })
            .onConflictDoNothing() // unique(query): a manual topic already owns it
            .run();
        }
        // Propose discovered voices the founder approves (no auto-follow). Resolve
        // first so we only propose real accounts, carrying name/followers along.
        const known = new Set<string>([
          ...investorRows.map((i) => normalizeHandle(i.xHandle)).filter(Boolean),
          ...trackedRows.map((a) => normalizeHandle(a.handle)).filter(Boolean),
        ]);
        const fresh = plan.candidateVoices.filter((v) => !known.has(v.handle));
        if (fresh.length > 0) {
          const users = await lookupUsers(fresh.map((v) => v.handle));
          const byHandle = new Map(users.map((u) => [normalizeHandle(u.username), u]));
          for (const v of fresh) {
            const u = byHandle.get(v.handle);
            if (!u) continue; // didn't resolve — don't propose a ghost handle
            createProposal({
              kind: "engage.track-author",
              summary: `Track @${u.username}${v.why ? ` — ${v.why}` : ""}`,
              payload: {
                author: {
                  handle: u.username,
                  name: u.name,
                  bio: u.description,
                  followerCount: u.followers,
                  category: "voice",
                  source: "discovered",
                  why: v.why,
                },
              },
            });
          }
        }
        setCursor("plan:acquisition", nowDate.toISOString(), nowDate.toISOString());
      } catch {
        /* planning is best-effort — never sink a sync over it */
      }
    }
  }

  // --- Posts. Incremental (sinceId watermark) so we only pay for NEW posts; the
  // `from:` query excludes replies (-is:reply) so we read ORIGINAL posts — where
  // an early reply lands — not buried thread replies. ---
  const fetched: XPostData[] = [];
  const replyFilter = cfg.includeReplies ? "" : " -is:reply";

  // Topic/keyword search (planner-authored + manual). Runs whenever there are
  // enabled topics — this is where trends + open-door discovery come from.
  async function runTopicSearch() {
    const topics = db.select().from(xTrackedTopics).where(eq(xTrackedTopics.enabled, true)).all();
    for (const t of topics) {
      if (!budget.canRead()) break;
      const posts = await searchRecent(t.query, budget, { sinceId: t.lastSinceId ?? undefined, maxPages: 1 });
      fetched.push(...posts);
      if (!dryRun) {
        const newest = posts[0]?.id ?? t.lastSinceId;
        db.update(xTrackedTopics)
          .set({ lastRunAt: nowDate.toISOString(), lastSinceId: newest ?? null })
          .where(eq(xTrackedTopics.id, t.id))
          .run();
      }
    }
  }

  if (cfg.investorListId || cfg.voicesListId) {
    if (cfg.investorListId) {
      const posts = await getListTweets(cfg.investorListId, budget, { sinceId: getCursor("list:investors") });
      fetched.push(...posts);
      if (!dryRun) setCursor("list:investors", posts[0]?.id, nowDate.toISOString());
    }
    if (cfg.voicesListId) {
      const posts = await getListTweets(cfg.voicesListId, budget, { sinceId: getCursor("list:voices") });
      fetched.push(...posts);
      if (!dryRun) setCursor("list:voices", posts[0]?.id, nowDate.toISOString());
    }
    await runTopicSearch();
  } else {
    // CRM-driven `from:` search, split by priority so budget flows to the things
    // that matter and discovery is never starved by the long tail:
    //   1. starred / tier-A/B investors (the core relationship targets)
    //   2. topic/keyword search (the space + open-door signals)
    //   3. remaining investors + tracked voices (the long tail)
    const ordered = [...investorRows].sort(
      (a, b) => Number(b.starred) - Number(a.starred) || (a.tier ?? "Z").localeCompare(b.tier ?? "Z"),
    );
    const priorityHandles: string[] = [];
    const tailSet = new Set<string>();
    for (const inv of ordered) {
      const h = normalizeHandle(inv.xHandle);
      if (!h) continue;
      const isPriority = inv.starred || inv.tier === "A" || inv.tier === "B";
      if (isPriority && priorityHandles.length < cfg.crmHandleCap) priorityHandles.push(h);
      else tailSet.add(h);
    }
    for (const a of trackedRows) {
      const h = normalizeHandle(a.handle);
      if (h) tailSet.add(h);
    }
    const prioritySet = new Set(priorityHandles);
    const tail = [...tailSet]
      .filter((h) => !prioritySet.has(h))
      .slice(0, Math.max(0, cfg.maxHandles - priorityHandles.length));

    const sinceFrom = getCursor("search:from");
    let newestFrom: string | undefined;
    const runFrom = async (handles: string[]) => {
      for (const batch of chunk(handles, 20)) {
        if (!budget.canRead()) return;
        const query = `(${batch.map((h) => `from:${h}`).join(" OR ")}) -is:retweet${replyFilter} lang:en`;
        const posts = await searchRecent(query, budget, { sinceId: sinceFrom, maxPages: 1 });
        fetched.push(...posts);
        newestFrom = newestId(newestFrom, posts[0]?.id);
      }
    };

    await runFrom(priorityHandles);
    await runTopicSearch();
    await runFrom(tail);
    if (!dryRun) setCursor("search:from", newestFrom, nowDate.toISOString());
  }

  // --- Dedupe in-memory (a handle can appear on both lists / batches). ---
  const byId = new Map<string, XPostData>();
  for (const p of fetched) if (!byId.has(p.id)) byId.set(p.id, p);
  const posts = [...byId.values()];

  // Per-author engagement baseline from this batch (velocity denominator),
  // falling back to the persisted baseline on the tracked-authors row.
  const sumByHandle = new Map<string, { total: number; n: number }>();
  for (const p of posts) {
    const h = normalizeHandle(p.authorHandle);
    if (!h) continue;
    const cur = sumByHandle.get(h) ?? { total: 0, n: 0 };
    cur.total += p.metrics.like + p.metrics.repost;
    cur.n += 1;
    sumByHandle.set(h, cur);
  }
  const baselineByHandle = new Map<string, number>();
  for (const [h, s] of sumByHandle) baselineByHandle.set(h, s.n ? s.total / s.n : 0);

  // Existing states (so a dismissed post never resurfaces, and upserts preserve state).
  const existingState = new Map<string, string>();
  if (posts.length > 0) {
    const ids = posts.map((p) => p.id);
    for (const ch of chunk(ids, 400)) {
      const rows = db
        .select({ postId: xPosts.postId, state: xPosts.state })
        .from(xPosts)
        .where(inArray(xPosts.postId, ch))
        .all();
      for (const r of rows) existingState.set(r.postId, r.state);
    }
  }

  // --- Score + cache each post. ---
  const scored: (RankedPostPreview & { raw: XPostData; investorId: number | null; intent: string | null })[] = [];
  for (const p of posts) {
    const handle = normalizeHandle(p.authorHandle);
    const investorId = index.handles.get(handle) ?? null;
    const inv = investorId != null ? investorById.get(investorId) ?? null : null;
    const tracked = trackedByHandle.get(handle);
    const category: RankInput["category"] = inv
      ? "investor"
      : (tracked?.category as RankInput["category"]) ?? "voice";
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
      category,
      tier: inv?.tier ?? null,
      starred: inv?.starred ?? false,
      followerCount: tracked?.followerCount ?? null,
      avgEngagement: tracked?.avgEngagement ?? baselineByHandle.get(handle) ?? null,
      authorEngagedYouRecently: reciprocityHandles.has(handle),
      investorAge: inv ? investorSignalState(inv, nowDate).ageDot : null,
      sectorTerms: cfg.sectorTerms,
      engagedThisWeek: engagedThisWeek.get(handle) ?? 0,
      alreadySeen: existingState.get(p.id) === "dismissed",
      now,
    });

    scored.push({
      handle: p.authorHandle,
      name: p.authorName,
      isInvestor: inv != null,
      intent,
      score: result.score,
      reasons: result.reasons,
      text: p.text,
      url: postUrl(p.authorHandle, p.id),
      raw: p,
      investorId,
    });

    if (dryRun) continue;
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
      authorRef: tracked?.id ?? null,
      intent,
      signalScore: result.score,
      velocity: result.velocity,
      reasons: JSON.stringify(result.reasons),
      scoredAt: nowDate.toISOString(),
    };
    db.insert(xPosts)
      .values(values)
      .onConflictDoUpdate({
        target: xPosts.postId,
        // Refresh metrics + score; PRESERVE `state` (founder's read/dismiss state).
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
          fetchedAt: nowDate.toISOString(),
        },
      })
      .run();
  }

  // Persist per-author baselines on tracked rows.
  if (!dryRun) {
    for (const a of trackedRows) {
      const h = normalizeHandle(a.handle);
      const base = baselineByHandle.get(h);
      if (base == null) continue;
      db.update(xTrackedAuthors)
        .set({ avgEngagement: base, baselineUpdatedAt: nowDate.toISOString() })
        .where(eq(xTrackedAuthors.id, a.id))
        .run();
    }
  }

  // --- LLM judge — now the PRIMARY ranker. The deterministic score only
  // pre-FILTERS which posts are worth judge tokens (and breaks ties); the judge
  // decides what surfaces and in what order. So the floor is low (let substantive
  // low-velocity posts through) and the cap is generous. Skipped without a key
  // (deterministic-only fallback). ---
  let judged = 0;
  if (!dryRun && hasAnthropicKey()) {
    const JUDGE_CAP = 60;
    const JUDGE_FLOOR = 0.08;
    const JUDGE_WINDOW_MS = 96 * 3_600_000;
    const candidates = db
      .select()
      .from(xPosts)
      .where(and(inArray(xPosts.state, ["new", "seen"]), isNull(xPosts.judgedAt)))
      .orderBy(desc(xPosts.signalScore))
      .limit(JUDGE_CAP)
      .all()
      .filter(
        (p) =>
          (p.signalScore ?? 0) >= JUDGE_FLOOR &&
          p.createdAt != null &&
          now - Date.parse(p.createdAt) <= JUDGE_WINDOW_MS,
      );
    if (candidates.length > 0) {
      const brief = buildEngageBrief();
      const judgments = await judgePosts(
        candidates.map((p) => {
          const inv = p.investorId != null ? investorById.get(p.investorId) : undefined;
          return {
            postId: p.postId,
            author: p.authorName ?? p.authorHandle,
            isInvestor: inv != null,
            tier: inv?.tier ?? null,
            investorContext: inv ? investorBlock(inv) : null,
            ageHours: p.createdAt ? (now - Date.parse(p.createdAt)) / 3_600_000 : 999,
            text: p.text ?? "",
            metrics: { like: p.likeCount, reply: p.replyCount, repost: p.repostCount },
          };
        }),
        { brief: brief.prompt },
      );
      const judgedIso = nowDate.toISOString();
      for (const [postId, j] of judgments) {
        db.update(xPosts)
          .set({
            judgedAt: judgedIso,
            judgeVerdict: j.surface ? "surface" : "skip",
            judgeIntent: j.intent,
            judgeScore: j.score,
            judgeRationale: j.rationale,
            judgeAngle: j.angle,
          })
          .where(eq(xPosts.postId, postId))
          .run();
      }
      judged = judgments.size;
    }
  }

  // --- Synthesize the curated "Trending topics" snapshot (LLM, throttled; token
  // cost only — no X reads). Extracted to lib/engage/topics so the Engage UI can
  // also force a refresh on demand. ---
  if (!dryRun) await synthesizeAndStoreTopics();

  // --- Persist the monthly read ledger. Stamp lastSyncAt on every real sync (even
  // a 0-read one that found nothing new) so "when did the feed last update" is
  // accurate; readsUsed only climbs when reads were actually spent. ---
  if (!dryRun) {
    db.insert(xReadUsage)
      .values({ yearMonth, readsUsed: usedThisMonth + budget.used, lastSyncAt: nowDate.toISOString() })
      .onConflictDoUpdate({
        target: xReadUsage.yearMonth,
        set: { readsUsed: usedThisMonth + budget.used, lastSyncAt: nowDate.toISOString() },
      })
      .run();
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    scanned: posts.length,
    reciprocityFound,
    judged,
    readsUsed: budget.used,
    budgetRemaining: Math.max(0, cap - usedThisMonth - budget.used),
    truncated: budget.truncated,
    topPosts: scored.slice(0, 15).map((p) => ({
      handle: p.handle,
      name: p.name,
      isInvestor: p.isInvestor,
      intent: p.intent,
      score: p.score,
      reasons: p.reasons,
      text: p.text,
      url: p.url,
    })),
  };
}
