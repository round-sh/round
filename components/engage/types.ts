import type { AgeDot } from "@/lib/crm/signals";
import type { WarmthStage } from "@/lib/engage/warmth";

/**
 * Serializable DTOs passed from the Engage server page to the client shell.
 * No DB rows or Date objects cross the boundary — everything is plain JSON.
 */

export type EngageMetrics = { like: number; reply: number; repost: number; quote: number };

/** A "why this surfaced" chip — `tone` drives its color (semantic, not hardcoded). */
export type WhyChip = {
  label: string;
  tone: "investor" | "heat" | "door" | "reciprocity" | "relationship" | "fresh" | "neutral";
};

export type EngageCardDTO = {
  postId: string;
  authorHandle: string | null;
  authorName: string | null;
  isInvestor: boolean;
  investorId: number | null;
  tier: string | null;
  starred: boolean;
  logoSrc: string | null;
  /** CRM freshness lane (investor authors only). */
  ageDot: AgeDot | null;
  daysQuiet: number | null;
  followerCount: number | null;
  /** X relationship stage for investor authors (cold → in-conversation). */
  warmthStage: WarmthStage | null;
  text: string;
  url: string | null;
  createdAtISO: string | null;
  metrics: EngageMetrics;
  intent: string | null;
  score: number;
  /** The LLM judge's opportunity-quality score 0..1 — the primary ranker (null if unjudged). */
  judgeScore: number | null;
  why: WhyChip[];
  /** The LLM judge's one-line reason this is worth engaging (null if unjudged). */
  judgeRationale: string | null;
};

/** A reciprocity event — someone engaged the founder. */
export type ReciprocityCardDTO = {
  id: number;
  authorHandle: string | null;
  authorName: string | null;
  isInvestor: boolean;
  investorId: number | null;
  tier: string | null;
  logoSrc: string | null;
  type: string; // like | reply | quote | follow | mention
  /** Their tweet id (for a reply deep link); null for a bare follow. */
  postId: string | null;
  text: string | null;
  url: string | null;
  createdAtISO: string | null;
  /** This is a reply BACK into a conversation the founder started — the meeting trigger. */
  replyBack: boolean;
  warmthStage: WarmthStage | null;
};

export type PostIdeaDTO = { id: number; hook: string; body: string };

/** A curated, LLM-synthesized trending topic from the founder's network. */
export type TopicDTO = {
  id: number;
  title: string;
  summary: string;
  angle: string;
  /** Distinct handles discussing it, derived from the underlying posts. */
  handles: string[];
  /** Representative posts behind the topic (for the browse/expand view). */
  samplePosts: { handle: string | null; text: string; url: string | null }[];
};

/** What the briefing was ranked from — powers the "why these surfaced" transparency. */
export type EngageCorpus = { posts: number; authors: number; days: number };

export type EngageSectionDTO = {
  key: string;
  title: string;
  subtitle: string | null;
  cards: EngageCardDTO[];
};

export type EngageWarmth = { touchesToday: number; openDoors: number; noticedYou: number };

/**
 * How much of the CRM the feed can actually see — its virtual list is the set of
 * investors with an X handle. `priorityGaps` names the highest-value untracked
 * investors (starred / tier-A) so the founder can close them.
 */
export type EngageCoverage = { tracked: number; total: number; untracked: number; priorityGaps: string[] };

export type EngageData = {
  dateLabel: string;
  totalCount: number;
  summary: string;
  warmth: EngageWarmth;
  /** CRM→feed coverage (how many investors the feed can see). */
  coverage: EngageCoverage;
  /** When the feed last synced, pre-formatted ("2h ago"); null if never. */
  lastSyncedLabel: string | null;
  reciprocity: ReciprocityCardDTO[];
  sections: EngageSectionDTO[];
  postIdeas: PostIdeaDTO[];
  /** Curated trending topics from the network (LLM-synthesized, tailored). */
  topics: TopicDTO[];
  /** The corpus this briefing was ranked from (the "why these" denominator). */
  corpus: EngageCorpus;
  /** Whether founder-voice AI drafts are available (ANTHROPIC_API_KEY set). */
  aiEnabled: boolean;
  /** Whether the feed has ever been synced (drives the cold-start state). */
  everSynced: boolean;
  /** Whether `selfHandle` is configured (drives the reciprocity nudge). */
  selfHandleSet: boolean;
};

/** One angle option for a drafted reply. */
export type ReplyAngle = { label: string; body: string };
