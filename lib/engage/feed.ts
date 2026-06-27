import { and, desc, eq, gte, inArray } from "drizzle-orm";

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import type {
  EngageCardDTO,
  EngageData,
  EngageSectionDTO,
  PostIdeaDTO,
  ReciprocityCardDTO,
  TopicDTO,
  WhyChip,
} from "@/components/engage/types";

import { db } from "../../db";
import {
  communications,
  investors,
  outreachDrafts,
  xPosts,
  xInteractions,
  xReadUsage,
  xTopics,
  type Investor,
  type XInteraction,
  type XPost,
} from "../../db/schema";
import { hasAnthropicKey } from "../ai/anthropic";
import { relativeTime } from "../crm/dates";
import { investorSignalState } from "../crm/signals";
import { readEngageConfig } from "../twitter/config";
import { buildWarmthMap, type Warmth } from "./warmth";

/**
 * Assemble the Engage briefing from the cached feed tables. Pure read + shape —
 * no network, no mutation. Returns serializable DTOs the client shell renders.
 *
 * The briefing is intentionally FINITE: a small, ranked set the founder can
 * clear. Sections are ordered by leverage to the raise — who noticed you, what
 * door opened, then what's worth a reply — so the highest-value moves are first.
 */

const ACTIVE_STATES = ["new", "seen"] as const;
const OPEN_DOORS_LIMIT = 5;
const REPLIES_LIMIT = 8;
const RECIPROCITY_LIMIT = 8;
const IDEAS_LIMIT = 3;
// Reply-window discipline: a reply still wants to be early, but the old 48h cut
// buried genuinely good, judge-approved posts. Widened now that the judge (not
// recency) leads ranking — substance can age a little. Doors stay open longer.
const REPLY_WINDOW_MS = 72 * 3_600_000;
const DOOR_WINDOW_MS = 96 * 3_600_000;

function parseWhy(raw: string | null): WhyChip[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WhyChip[]) : [];
  } catch {
    return [];
  }
}

function toCard(p: XPost, inv: Investor | undefined, now: Date, warmth: Map<number, Warmth>): EngageCardDTO {
  const sig = inv ? investorSignalState(inv, now) : null;
  return {
    postId: p.postId,
    authorHandle: p.authorHandle,
    authorName: p.authorName,
    isInvestor: inv != null,
    investorId: inv?.id ?? null,
    tier: inv?.tier ?? null,
    starred: inv?.starred ?? false,
    logoSrc: inv ? resolveLogoSrc(inv.logo) : null,
    ageDot: sig?.ageDot ?? null,
    daysQuiet: sig?.daysQuiet ?? null,
    followerCount: null,
    warmthStage: inv ? warmth.get(inv.id)?.stage ?? null : null,
    text: p.text ?? "",
    url: p.url,
    createdAtISO: p.createdAt,
    metrics: { like: p.likeCount, reply: p.replyCount, repost: p.repostCount, quote: p.quoteCount },
    // Prefer the judge's semantic intent over the regex heuristic when present.
    intent: p.judgeIntent ?? p.intent,
    score: p.signalScore ?? 0,
    judgeScore: p.judgeScore ?? null,
    why: parseWhy(p.reasons),
    judgeRationale: p.judgeRationale,
  };
}

function toReciprocityCard(
  r: XInteraction,
  inv: Investor | undefined,
  warmth: Map<number, Warmth>,
): ReciprocityCardDTO {
  const w = inv ? warmth.get(inv.id) : undefined;
  // A reply-back = they replied/quoted me AND I've already touched them — i.e.
  // a two-way conversation is live. That's the trigger to ask for a meeting.
  const replyBack = inv != null && (r.type === "reply" || r.type === "quote") && (w?.touches ?? 0) >= 1;
  return {
    id: r.id,
    authorHandle: r.authorHandle,
    authorName: r.authorName,
    isInvestor: inv != null,
    investorId: inv?.id ?? null,
    tier: inv?.tier ?? null,
    logoSrc: inv ? resolveLogoSrc(inv.logo) : null,
    type: r.type,
    postId: r.postId,
    text: r.text,
    url: r.url,
    createdAtISO: r.createdAt,
    replyBack,
    warmthStage: w?.stage ?? null,
  };
}

export function buildEngageData(): EngageData {
  const now = new Date();
  const cfg = readEngageConfig();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);

  const investorRows = db.select().from(investors).all();
  const investorById = new Map<number, Investor>(investorRows.map((r) => [r.id, r]));
  const warmthMap = buildWarmthMap();

  // --- Reciprocity ("who noticed you") — investors first, then most recent. ---
  const recRows = db
    .select()
    .from(xInteractions)
    .where(inArray(xInteractions.state, [...ACTIVE_STATES]))
    .orderBy(desc(xInteractions.createdAt))
    .all();
  const reciprocity = recRows
    .map((r) => toReciprocityCard(r, r.investorId != null ? investorById.get(r.investorId) : undefined, warmthMap))
    // Live conversations (reply-backs) first, then investors, then most recent.
    .sort((a, b) => Number(b.replyBack) - Number(a.replyBack) || Number(b.isInvestor) - Number(a.isInvestor))
    .slice(0, RECIPROCITY_LIMIT);

  // --- Posts, ranked. ---
  const postRows = db
    .select()
    .from(xPosts)
    .where(inArray(xPosts.state, [...ACTIVE_STATES]))
    .orderBy(desc(xPosts.signalScore))
    .limit(80)
    .all();

  // Judge-led ranking. The judge is the primary arbiter of "worth a reply": drop
  // what it vetoed, then order by judge quality first (judged posts above
  // un-judged, then by judgeScore), with the deterministic score only as a
  // tiebreaker. Its (semantic) intent drives lane assignment.
  const nowMs = now.getTime();
  const ranked = postRows
    .filter((p) => p.judgeVerdict !== "skip")
    .map((p) => ({
      card: toCard(p, p.investorId != null ? investorById.get(p.investorId) : undefined, now, warmthMap),
      effIntent: p.judgeIntent ?? p.intent,
      ageMs: p.createdAt ? nowMs - Date.parse(p.createdAt) : Infinity,
      judged: p.judgedAt != null ? 1 : 0,
      judgeScore: p.judgeScore ?? 0,
      det: p.signalScore ?? 0,
    }))
    .sort(
      (a, b) =>
        b.judged - a.judged ||
        b.judgeScore - a.judgeScore ||
        b.det - a.det,
    );

  // When the judge has run this corpus, surface ONLY judge-vetted posts — an
  // unjudged post is un-vetted, and the regex intent classifier tags too much
  // macro noise as "open-door" (e.g. "SpaceX raising $85B"). Without a judge
  // (no Anthropic key) fall back to the deterministic order so the feed still works.
  const hasJudged = ranked.some((r) => r.judged);
  const openDoorCards: EngageCardDTO[] = [];
  const replyCards: EngageCardDTO[] = [];
  for (const r of ranked) {
    if (hasJudged && !r.judged) continue;
    if (r.effIntent === "open-door") {
      if (r.ageMs <= DOOR_WINDOW_MS && openDoorCards.length < OPEN_DOORS_LIMIT) openDoorCards.push(r.card);
    } else if (r.ageMs <= REPLY_WINDOW_MS && replyCards.length < REPLIES_LIMIT) {
      replyCards.push(r.card);
    }
  }

  const sections: EngageSectionDTO[] = [];
  if (openDoorCards.length > 0) {
    sections.push({
      key: "open-doors",
      title: "Open doors",
      subtitle: "Fundraise-relevant signals — a timely, warm way in.",
      cards: openDoorCards,
    });
  }
  if (replyCards.length > 0) {
    sections.push({
      key: "needs-reply",
      title: "Worth a reply",
      subtitle: "Where a sharp, early reply gets seen by the right people.",
      cards: replyCards,
    });
  }

  // --- Worth writing about (existing generated ideas). ---
  const ideaRows = db
    .select()
    .from(outreachDrafts)
    .where(and(eq(outreachDrafts.kind, "x-post"), eq(outreachDrafts.status, "draft")))
    .orderBy(desc(outreachDrafts.createdAt))
    .limit(IDEAS_LIMIT)
    .all();
  const postIdeas: PostIdeaDTO[] = ideaRows.map((d) => ({
    id: d.id,
    hook: d.subject?.trim() || (d.body ?? "").split("\n")[0].slice(0, 80),
    body: d.body ?? "",
  }));

  // --- Curated trending topics (LLM-synthesized snapshot in xTopics) + the
  // corpus stats that power the "why these surfaced" transparency line. ---
  const corpusRows = db
    .select({ text: xPosts.text, authorHandle: xPosts.authorHandle })
    .from(xPosts)
    .where(inArray(xPosts.state, [...ACTIVE_STATES]))
    .all();
  const corpus = {
    posts: corpusRows.length,
    authors: new Set(corpusRows.map((r) => r.authorHandle).filter(Boolean)).size,
    days: 7,
  };

  const topics: TopicDTO[] = db
    .select()
    .from(xTopics)
    .orderBy(xTopics.rank)
    .all()
    .map((t) => {
      const ids = parsePostIds(t.postIds);
      const samplePosts = ids.length
        ? db
            .select({ handle: xPosts.authorHandle, text: xPosts.text, url: xPosts.url })
            .from(xPosts)
            .where(inArray(xPosts.postId, ids))
            .all()
            .slice(0, 4)
            .map((p) => ({ handle: p.handle, text: p.text ?? "", url: p.url }))
        : [];
      const handles = [...new Set(samplePosts.map((p) => p.handle).filter((h): h is string => Boolean(h)))];
      return { id: t.id, title: t.title, summary: t.summary ?? "", angle: t.angle ?? "", handles, samplePosts };
    });

  // --- Warmth strip: X touches logged today + doors open + people who noticed you. ---
  const touchesToday = db
    .select({ id: communications.id })
    .from(communications)
    .where(and(eq(communications.source, "xfeed"), gte(communications.createdAt, dayStart.toISOString())))
    .all().length;
  const warmth = { touchesToday, openDoors: openDoorCards.length, noticedYou: reciprocity.length };

  // --- CRM→feed coverage: the feed's reach is the investors with an X handle. ---
  const untrackedRows = investorRows.filter((r) => !r.xHandle || !r.xHandle.trim());
  const priorityGaps = untrackedRows
    .filter((r) => r.starred || r.tier === "A")
    .sort((a, b) => Number(b.starred) - Number(a.starred) || (a.tier ?? "Z").localeCompare(b.tier ?? "Z"))
    .slice(0, 6)
    .map((r) => r.name);
  const coverage = {
    tracked: investorRows.length - untrackedRows.length,
    total: investorRows.length,
    untracked: untrackedRows.length,
    priorityGaps,
  };

  // --- When the feed last refreshed (stamped on every real `twitter sync`). ---
  const lastUsage = db
    .select({ at: xReadUsage.lastSyncAt })
    .from(xReadUsage)
    .orderBy(desc(xReadUsage.lastSyncAt))
    .limit(1)
    .get();
  const lastSyncedLabel = relativeTime(lastUsage?.at ?? null, now);

  const totalCount = reciprocity.length + openDoorCards.length + replyCards.length;
  const everSynced = postRows.length > 0 || recRows.length > 0;

  return {
    dateLabel: now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
    totalCount,
    summary: buildSummary(warmth, totalCount),
    warmth,
    coverage,
    lastSyncedLabel,
    reciprocity,
    sections,
    postIdeas,
    topics,
    corpus,
    aiEnabled: hasAnthropicKey(),
    everSynced,
    selfHandleSet: Boolean(cfg.selfHandle),
  };
}

/** Parse the JSON `postIds` array stored on a topic row. */
function parsePostIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function buildSummary(
  warmth: { touchesToday: number; openDoors: number; noticedYou: number },
  total: number,
): string {
  if (total === 0) return "Quiet right now — nothing needs you. Next pull will surface what's new.";
  const parts: string[] = [];
  if (warmth.noticedYou > 0)
    parts.push(`${warmth.noticedYou} ${warmth.noticedYou === 1 ? "person" : "people"} noticed you`);
  if (warmth.openDoors > 0) parts.push(`${warmth.openDoors} ${warmth.openDoors === 1 ? "door" : "doors"} open`);
  if (parts.length === 0) return `${total} ${total === 1 ? "thing" : "things"} worth your attention.`;
  return `${parts.join(" · ")}.`;
}
