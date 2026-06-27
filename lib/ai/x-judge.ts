import { hasAnthropicKey, TALKING_POINTS_MODEL } from "./anthropic";
import { readProductContext } from "./product-context";
import { runTextPrompt } from "./run";

/**
 * LLM-as-judge for the Engage feed. The deterministic ranker (lib/twitter/rank.ts)
 * is cheap and good at ORDER (freshness, crowding, author priority), but it can't
 * tell a substantive reply opportunity from promo/noise, or classify a real
 * "open door" the way a regex can't. So we judge only the deterministic
 * shortlist: one batched call per sync, each post judged once, gated behind the
 * Anthropic key (no key → empty map → deterministic-only, unchanged).
 *
 * The judge decides, per post: SURFACE or skip (which to put forward), a refined
 * intent, an opportunity-quality score, and a short rationale + suggested angle.
 */

export type JudgeCandidate = {
  postId: string;
  author: string | null;
  isInvestor: boolean;
  tier: string | null;
  ageHours: number;
  text: string;
  metrics: { like: number; reply: number; repost: number };
  /** Compact investor record (investorBlock) when the author is a CRM investor. */
  investorContext?: string | null;
};

export type Judgment = {
  surface: boolean;
  /** open-door | question | hot-take | build-in-public | insight | announcement | noise */
  intent: string;
  score: number; // 0..1 opportunity quality
  rationale: string;
  angle: string;
};

const VALID_INTENTS = new Set([
  "open-door",
  "question",
  "hot-take",
  "build-in-public",
  "insight",
  "announcement",
  "noise",
]);

function extractArray(text: string): unknown[] | null {
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Judge a batch of candidate posts. Returns postId → Judgment for the ones the
 * model returned; callers persist these and treat missing entries as un-judged.
 */
export async function judgePosts(
  candidates: JudgeCandidate[],
  opts: { brief?: string } = {},
): Promise<Map<string, Judgment>> {
  const out = new Map<string, Judgment>();
  if (!hasAnthropicKey() || candidates.length === 0) return out;

  // Prefer the shared founder brief (company + raise stage/target + target-investor
  // theses) when the caller supplies it; fall back to raw company docs.
  const briefText = opts.brief?.trim() || readProductContext().text;
  const contextSection = briefText
    ? `THE FOUNDER BRIEF (judge relevance + credible value-add against THIS — note the raise stage: a pre-seed founder gets nothing from late-stage cap-table threads):\n\n${briefText}`
    : "No company docs available; judge on general fit for an early-stage technical founder building in AI infra / agents / dev tools.";

  const system = [
    "You are the editorial judge for a founder's X engagement feed. The founder is raising a round and wants to build relationships with target investors and their industry by replying to the RIGHT posts — where an early, substantive reply gets them on the radar of someone who matters. You are the PRIMARY ranker: your score decides ordering, so be calibrated and decisive.",
    contextSection,
    [
      "For each post, decide:",
      "- surface (boolean): TRUE only if this is a genuinely good engagement opportunity — the founder can add a specific, credible point; it's from someone worth reaching (target investors weigh heavily, and the investorContext tells you their thesis/fit); it's substantive and on-topic for THIS founder's space and stage. FALSE for promos, pure link-drops, giveaways, engagement-bait, vague platitudes, off-topic chatter, stage-irrelevant content, or posts already so saturated a reply won't be seen.",
      "- intent (one of): open-door (a fundraise-relevant signal — new fund, actively investing, thesis match, 'what are you building', a problem the founder solves) | question | hot-take | build-in-public | insight | announcement | noise.",
      "- score (0.0-1.0): the quality of the engagement opportunity for THIS founder. Reserve >0.8 for standout doors/questions from real targets; use the full range so ordering is meaningful.",
      "- rationale: ≤12 words, why it's worth engaging (or why skip).",
      "- angle: ≤12 words, a concrete way the founder could add value in a reply (empty string if skip).",
      "Be discerning — most posts are NOT worth a reply. It's better to skip a mediocre post than to surface it.",
    ].join("\n"),
    'Output contract (strict): respond with ONLY a JSON array, one object per input post, each {"id": string, "surface": boolean, "intent": string, "score": number, "rationale": string, "angle": string}. No prose outside the JSON.',
  ].join("\n\n");

  const user = JSON.stringify(
    candidates.map((c) => ({
      id: c.postId,
      author: c.author,
      investor: c.isInvestor,
      tier: c.tier,
      investorContext: c.investorContext || undefined,
      ageHours: Math.round(c.ageHours),
      likes: c.metrics.like,
      replies: c.metrics.reply,
      reposts: c.metrics.repost,
      text: c.text.slice(0, 400),
    })),
  );

  // The hasAnthropicKey() gate above already returned the empty map when there's
  // no key; an API error still propagates to the caller (syncTwitter) as before.
  const result = await runTextPrompt({
    system,
    user: `Posts to judge:\n${user}\n\nReturn the JSON array now.`,
    model: TALKING_POINTS_MODEL,
    maxTokens: 2048,
  });
  if (!result.ok) {
    if (result.reason === "api") throw result.error;
    return out;
  }

  const arr = extractArray(result.data);
  if (!arr) return out;

  for (const raw of arr) {
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id : null;
    if (!id) continue;
    const intent = typeof r.intent === "string" && VALID_INTENTS.has(r.intent) ? r.intent : "insight";
    const score = typeof r.score === "number" ? Math.max(0, Math.min(1, r.score)) : 0.5;
    out.set(id, {
      surface: r.surface !== false && intent !== "noise",
      intent,
      score,
      rationale: typeof r.rationale === "string" ? r.rationale.trim().slice(0, 140) : "",
      angle: typeof r.angle === "string" ? r.angle.trim().slice(0, 140) : "",
    });
  }
  return out;
}
