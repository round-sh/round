/**
 * Engage ranking — a pure, deterministic scorer (no I/O), mirroring the
 * discipline of lib/crm/signals.ts so the score is debuggable and the "why this
 * surfaced" chips are honest (derived from the actual top-contributing signals).
 *
 * score = noveltyGate × overEngagementDamp × Σ wᵢ·sᵢ, each sᵢ normalized to 0..1.
 *
 * Reweighted to LEAD with the signals that move a raise: reciprocity (a target
 * investor engaged you) and open-door intent (new fund / "what are you building" /
 * thesis match) outrank generic engagement. Velocity is normalized by the
 * author's own baseline, so a small account's unusually hot post can out-rank a
 * megastar's routine one.
 */

export type PostIntent =
  | "open-door"
  | "question"
  | "hot-take"
  | "build-in-public"
  | "announcement"
  | null;

export type RankInput = {
  post: {
    likeCount: number;
    replyCount: number;
    repostCount: number;
    quoteCount: number;
    createdAt: string | null;
    isReply: boolean;
    isQuote: boolean;
    lang: string | null;
    text: string;
    intent: PostIntent;
  };
  /** "investor" posts are prioritized over "voice"/"peer"/"follower". */
  category: "investor" | "voice" | "peer" | "follower";
  tier: string | null; // A | B | C — only meaningful for investors
  starred: boolean;
  followerCount: number | null;
  /** Rolling mean (likes+reposts)/post for this author — the velocity baseline. */
  avgEngagement: number | null;
  /** This author has engaged the founder recently (from xInteractions). */
  authorEngagedYouRecently: boolean;
  /** CRM relationship freshness for investor authors. */
  investorAge: "fresh" | "warming" | "stale" | "untouched" | null;
  /** Sector keywords (normalized, lowercase) from the company profile. */
  sectorTerms: string[];
  /** How many times the founder has already engaged this author in the last 7d. */
  engagedThisWeek: number;
  /** True if this post was already shown/dismissed — collapses the score to 0. */
  alreadySeen: boolean;
  now: number; // Date.now()
};

export type RankBreakdown = {
  reciprocity: number;
  openDoor: number;
  freshness: number;
  authorPriority: number;
  relevance: number;
  engageability: number;
  heat: number;
  relationship: number;
};

/** A structured "why this surfaced" chip — `tone` drives its color in the UI. */
export type WhyReason = {
  label: string;
  tone: "investor" | "heat" | "door" | "reciprocity" | "relationship" | "fresh" | "neutral";
};

export type RankResult = {
  score: number;
  velocity: number; // engagement per hour (raw, for display + storage)
  breakdown: RankBreakdown;
  reasons: WhyReason[];
};

/**
 * Weights for the deterministic score. NOTE: as of the judge-led redesign this
 * score no longer decides final ordering — the LLM judge does. Its job now is to
 * (a) pre-filter which posts are worth judge tokens and (b) break ties. So the
 * weights lead with SUBSTANCE signals (relevance to the space, open-door intent,
 * reciprocity, engageability) over pure recency/reach — a substantive post from a
 * relevant voice should clear the judge floor even if it isn't fresh or viral.
 * "heat" stays minimal (a saturated viral post is the worst place to reply).
 */
export const WEIGHTS = {
  authorPriority: 0.2,
  relevance: 0.18,
  openDoor: 0.15,
  reciprocity: 0.15,
  engageability: 0.14,
  freshness: 0.12,
  relationship: 0.04,
  heat: 0.02,
} as const;

/** Diminishing-returns squash to 0..1. */
function squash(x: number): number {
  return x <= 0 ? 0 : x / (x + 1);
}

function hoursSince(iso: string | null, now: number): number {
  if (!iso) return 9999;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 9999;
  return Math.max(0, (now - t) / 3_600_000);
}

function authorPriorityScore(input: RankInput): number {
  if (input.category === "investor") {
    const base = input.tier === "A" ? 1.0 : input.tier === "B" ? 0.75 : input.tier === "C" ? 0.5 : 0.6;
    return Math.min(1, base + (input.starred ? 0.15 : 0));
  }
  if (input.category === "peer") return 0.45;
  if (input.category === "follower") return 0.35;
  return 0.4; // voice
}

/** Fraction of sector terms present in the post text (token-boundary, capped). */
function relevanceScore(text: string, sectorTerms: string[]): number {
  if (sectorTerms.length === 0) return 0;
  const hay = ` ${text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ")} `;
  let hits = 0;
  for (const term of sectorTerms) {
    if (term && hay.includes(` ${term} `)) hits += 1;
  }
  // Two solid matches already signal strong relevance.
  return Math.min(1, hits / 2);
}

function engageabilityScore(intent: PostIntent): number {
  switch (intent) {
    case "question":
      return 1.0;
    case "hot-take":
      return 0.8;
    case "build-in-public":
      return 0.7;
    case "open-door":
      return 0.6; // open-door is scored on its own axis; still engageable
    case "announcement":
      return 0.2;
    default:
      return 0.4;
  }
}

function relationshipScore(age: RankInput["investorAge"]): number {
  switch (age) {
    case "stale":
      return 1.0; // a ghosting investor newly active — the warm re-open
    case "warming":
      return 0.6;
    case "untouched":
      return 0.3;
    case "fresh":
      return 0.2;
    default:
      return 0;
  }
}

export function scorePost(input: RankInput): RankResult {
  const hours = hoursSince(input.post.createdAt, input.now);
  const engagement =
    input.post.likeCount + input.post.repostCount + input.post.quoteCount;
  const velocity = engagement / Math.max(hours, 0.5);

  // Heat relative to the author's own baseline — a minor awareness signal only.
  const baseline = Math.max(input.avgEngagement ?? 0, 5);
  const relativeHeat = engagement / baseline;

  // Freshness — the dominant signal for a reply that gets SEEN. Steep decay
  // (≈1 at post, 0.5 at 4h, 0.25 at 12h): replying inside the window beats
  // replying to anything older, regardless of how viral it got.
  const freshness = 1 / (1 + hours / 4);

  // Crowding penalty — a post already buried under replies is a poor target no
  // matter how hot. Caps at a 0.5× cut so a great author still surfaces, lower.
  const crowding = 1 - Math.min(0.5, input.post.replyCount / 150);

  const breakdown: RankBreakdown = {
    reciprocity: input.authorEngagedYouRecently ? (input.category === "investor" ? 1.0 : 0.6) : 0,
    openDoor: input.post.intent === "open-door" ? 1.0 : 0,
    freshness,
    authorPriority: authorPriorityScore(input),
    relevance: relevanceScore(input.post.text, input.sectorTerms),
    engageability: engageabilityScore(input.post.intent),
    heat: squash(relativeHeat),
    relationship: relationshipScore(input.investorAge),
  };

  let score =
    (breakdown.freshness * WEIGHTS.freshness +
      breakdown.authorPriority * WEIGHTS.authorPriority +
      breakdown.engageability * WEIGHTS.engageability +
      breakdown.reciprocity * WEIGHTS.reciprocity +
      breakdown.relevance * WEIGHTS.relevance +
      breakdown.openDoor * WEIGHTS.openDoor +
      breakdown.heat * WEIGHTS.heat +
      breakdown.relationship * WEIGHTS.relationship) *
    crowding;

  // English-only bias for a US founder; non-English posts aren't suppressed to 0
  // but are damped so they don't crowd out actionable cards.
  if (input.post.lang && input.post.lang !== "en") score *= 0.6;

  // Over-engagement damp — replying to the same person 4× a week reads as
  // desperate. Soft taper, not a hard cut.
  if (input.engagedThisWeek >= 3) score *= 0.5;
  else if (input.engagedThisWeek === 2) score *= 0.8;

  // Novelty gate — a post already shown/dismissed never resurfaces.
  if (input.alreadySeen) score = 0;

  return { score, velocity, breakdown, reasons: reasonsFor(breakdown, input, relativeHeat, hours) };
}

/** Ordered, causal explanations from the top-contributing signals (for chips). */
function reasonsFor(b: RankBreakdown, input: RankInput, relativeHeat: number, hours: number): WhyReason[] {
  const out: (WhyReason & { weight: number })[] = [];
  if (b.reciprocity > 0)
    out.push({ weight: b.reciprocity * WEIGHTS.reciprocity, label: "Engaged your post", tone: "reciprocity" });
  if (b.openDoor > 0) out.push({ weight: b.openDoor * WEIGHTS.openDoor, label: "Open door", tone: "door" });
  // The reply-job chip: fresh AND not yet crowded → your reply can be the one seen.
  if (hours <= 3 && input.post.replyCount < 15)
    out.push({
      weight: b.freshness * WEIGHTS.freshness + 0.05,
      label: hours < 1 ? "Just posted — be first" : "Early — few replies",
      tone: "fresh",
    });
  if (input.category === "investor")
    out.push({
      weight: b.authorPriority * WEIGHTS.authorPriority,
      label: input.tier ? `${input.tier}-tier investor` : "Target investor",
      tone: "investor",
    });
  if (b.relevance > 0)
    out.push({ weight: b.relevance * WEIGHTS.relevance, label: "About your space", tone: "neutral" });
  if (b.engageability >= 0.7 && input.post.intent === "question")
    out.push({ weight: b.engageability * WEIGHTS.engageability, label: "Open question", tone: "neutral" });
  // Heat stays as a minor awareness chip (only when genuinely unusual), never a
  // primary reason to reply.
  if (relativeHeat >= 3)
    out.push({ weight: b.heat * WEIGHTS.heat, label: `${Math.round(relativeHeat)}× their usual`, tone: "heat" });
  if (b.relationship >= 1)
    out.push({ weight: b.relationship * WEIGHTS.relationship, label: "Quiet — now active", tone: "relationship" });

  return out
    .sort((a, b2) => b2.weight - a.weight)
    .slice(0, 2)
    .map((r) => ({ label: r.label, tone: r.tone }));
}
