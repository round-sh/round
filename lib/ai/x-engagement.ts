import type { Investor } from "@/db/schema";

import { hasAnthropicKey, OUTREACH_MODEL } from "./anthropic";
import { readProductContext } from "./product-context";
import { runJsonPrompt } from "./run";
import { investorBlock } from "./talking-points";
import { readVoiceGuide } from "./voice";

/** The founder's voice guide as a prompt block, or "" when none is saved. */
function voiceSection(): string {
  const guide = readVoiceGuide();
  return guide
    ? `\n\nTHE FOUNDER'S VOICE GUIDE — match this exactly; it is how they actually sound. It overrides any default tone:\n\n${guide}`
    : "";
}

/**
 * Founder-voice X engagement drafts — replies to a post, and original post ideas.
 * Same discipline as lib/ai/outreach-email.ts: lazy Anthropic client, product
 * context for the founder's substance, strict JSON out, hard voice guardrails so
 * a draft never reads like AI sludge (the fastest way to torch credibility with
 * investors who can smell it).
 *
 * Degrades cleanly: with no ANTHROPIC_API_KEY both functions return null and the
 * caller falls back to opening X with the post in view (no canned text).
 */

export type ReplyAngle = { label: string; body: string };

const REPLY_VOICE = [
  "VOICE & RULES (strict):",
  "- You ARE the founder replying in their own name — first person, plain, direct, like a smart busy person typed it in 20 seconds.",
  "- ADDITIVE only: add a specific insight, a sharp question, a concrete number, or a useful counter. Never 'great post', 'so true', 'love this', or empty agreement.",
  "- Each reply ≤ 260 characters. No hashtags, no emoji spam (one at most, only if natural), no @-handle stuffing.",
  "- Specific over clever. Draw substance from the founder's company context; never invent facts, metrics, or a relationship that isn't there.",
  "- Ban list: 'great point', 'this is gold', 'couldn't agree more', 'thanks for sharing', 'game-changing', 'leverage', 'circle back', exclamation-stacking.",
  "- It must read like a real human reply that earns a follow-back — not marketing.",
].join("\n");

// Both public functions gate on hasAnthropicKey() up front (returning null), then
// historically let an API error propagate to the caller's try/catch and returned
// null on unparseable output. runJson preserves that: rethrow on api, null on parse.
async function runJson(system: string, user: string): Promise<Record<string, unknown> | null> {
  const result = await runJsonPrompt({ system, user, model: OUTREACH_MODEL, maxTokens: 1024 });
  if (!result.ok) {
    if (result.reason === "api") throw result.error;
    return null;
  }
  return result.data;
}

/**
 * Draft 2–3 distinct reply angles to a post, in the founder's voice. Returns null
 * when AI is unavailable so the UI can fall back to open-on-X.
 */
export async function generateXReply(opts: {
  postText: string;
  authorName: string | null;
  authorHandle: string | null;
  investor?: Investor | null;
  /** Free-text founder steering for a regenerate ("sharper", "add a number"). */
  instruction?: string;
  /** The LLM judge's suggested value-add angle — seeds the draft so it starts from
   *  the exact insight the editor spotted. */
  judgeAngle?: string;
}): Promise<ReplyAngle[] | null> {
  if (!hasAnthropicKey()) return null;

  const product = readProductContext();
  const productSection = product.text
    ? `The founder's company context (the well to draw substance from — never invent beyond it):\n\n${product.text}`
    : "No company docs available. Keep replies anchored on a genuine, specific reaction; do not invent product facts or metrics.";

  const investorSection = opts.investor
    ? `\n\nThe author is a target investor. Their record (useful for a relevant, non-fawning reply — do NOT pitch them):\n${investorBlock(opts.investor)}`
    : "";

  const seed = opts.judgeAngle?.trim()
    ? `\n\nAn editor reviewing this post flagged the strongest way to add value here: "${opts.judgeAngle.trim()}". Make the "Add insight" angle build directly on this; the other two can take different approaches.`
    : "";

  const steering = opts.instruction?.trim()
    ? `\n\nREVISION STEERING (honor it, but keep every VOICE & RULES guardrail): ${opts.instruction.trim()}`
    : "";

  const system = [
    "You draft short X (Twitter) replies that will be posted under a startup founder's own name.",
    productSection,
    REPLY_VOICE + voiceSection(),
    'Output contract (strict): respond with ONLY {"angles": [{"label": string, "body": string}]} — exactly 3 angles with labels "Add insight", "Sharp question", and "Contrarian", in that order. No prose outside the JSON.',
  ].join("\n\n");

  const author = opts.authorName ?? opts.authorHandle ?? "someone";
  const user = `Post by ${author}:\n"""\n${opts.postText}\n"""${investorSection}${seed}${steering}\n\nWrite the 3 reply angles as JSON now.`;

  const parsed = await runJson(system, user);
  const raw = parsed?.angles;
  if (!Array.isArray(raw)) return null;
  const angles = raw
    .map((a) => ({
      label: typeof (a as ReplyAngle).label === "string" ? (a as ReplyAngle).label.trim() : "",
      body: typeof (a as ReplyAngle).body === "string" ? (a as ReplyAngle).body.trim() : "",
    }))
    .filter((a) => a.body);
  return angles.length > 0 ? angles : null;
}

export type PostIdea = { hook: string; body: string };

/**
 * Draft an original post idea in the founder's voice, optionally sparked by a
 * post they saw. Returns null when AI is unavailable.
 */
export async function generateXPostIdea(opts: { seedText?: string; topic?: string }): Promise<PostIdea | null> {
  if (!hasAnthropicKey()) return null;

  const product = readProductContext();
  const productSection = product.text
    ? `The founder's company context (the only source of real specifics — never invent beyond it):\n\n${product.text}`
    : "No company docs available — keep the post honest and non-specific rather than inventing facts.";

  const spark = opts.seedText
    ? `\n\nSpark — a post in the founder's network worth responding to with their own take:\n"""\n${opts.seedText}\n"""`
    : opts.topic
      ? `\n\nTopic trending in the founder's network: ${opts.topic}`
      : "";

  const system = [
    "You draft original X posts in a startup founder's own voice — build-in-public, honest, specific.",
    productSection,
    [
      "VOICE & RULES (strict):",
      "- First person, plain, direct. Build-in-public and honest-failure framing beats polished marketing.",
      "- Lead with a strong hook (the load-bearing first line). One idea, tightly. ≤ 280 characters for a single post.",
      "- The founder must be uniquely positioned to say this — draw on their real work. No generic advice, no thread-bait, no buzzwords, no emoji spam.",
      "- Never invent metrics or facts not in the company context.",
    ].join("\n") + voiceSection(),
    'Output contract (strict): respond with ONLY {"hook": string, "body": string}. `hook` is the first line; `body` is the full post text (including the hook). No prose outside the JSON.',
  ].join("\n\n");

  const parsed = await runJson(system, `Write one post idea as JSON now.${spark}`);
  const hook = typeof parsed?.hook === "string" ? parsed.hook.trim() : "";
  const body = typeof parsed?.body === "string" ? parsed.body.trim() : "";
  if (!body) return null;
  return { hook: hook || body.split("\n")[0], body };
}
