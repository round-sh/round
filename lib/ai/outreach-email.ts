import type { Investor, InvestorSignal, Meeting, Objection } from "@/db/schema";

import { OUTREACH_MODEL } from "./anthropic";
import { investorBlock } from "./talking-points";
import { readProductContext } from "./product-context";
import { runJsonPrompt } from "./run";
import { usdCompact } from "../format";

/**
 * Draft one outreach email to a specific investor, in the founder's own voice.
 *
 * The whole bar here is the opposite of generic fundraising spam: hyper-targeted
 * to THIS investor (their thesis, a recent signal, a prior conversation), in a
 * founder's plain voice, and short enough to read on a phone. The guardrails in
 * the system prompt are load-bearing — they are what separate a real founder
 * note from "I hope this email finds you well." One non-streaming call; output
 * is strict JSON ({subject, body}) so the review card can render both halves.
 *
 * Mirrors lib/ai/talking-points.ts: lazy Anthropic client, investorBlock for the
 * investor record, readProductContext for the founder's side. Empty/failed
 * output is a soft failure the caller surfaces — nothing is ever invented.
 */

export type OutreachKind = "intro-request" | "follow-up";

export type OutreachContext = {
  kind: OutreachKind;
  /** Active round name, for one grounded line about what's being raised. */
  roundName: string | null;
  /** Dollars left to close — context for the founder, NOT to quote at investors. */
  gap: number;
  /** Recent meetings with this investor (drives a real follow-up reference). */
  meetings: Meeting[];
  /** Objections this investor raised — a follow-up can address one head-on. */
  objections: Objection[];
  /** Recent external signals about the investor (a timely, specific hook). */
  signals: InvestorSignal[];
  /**
   * The specific person to address the email to (a contact at the org). When
   * absent the email stays org-level. Drives the greeting only — the substance
   * still comes from the investor record + signals.
   */
  recipient?: { name: string; role: string | null };
  /**
   * Optional founder steering for a regenerate — a free-text nudge ("make it
   * shorter", "lead with the pilot", "warmer"). Redirects content/tone only; the
   * VOICE & RULES guardrails still bind.
   */
  instruction?: string;
};

export type GeneratedEmail = { subject: string; body: string };

const MAX_SIGNALS = 6;
const MAX_MEETINGS = 3;
const MAX_OBJECTIONS = 4;

function signalsBlock(signals: InvestorSignal[]): string {
  if (signals.length === 0) return "";
  const items = signals
    .slice(0, MAX_SIGNALS)
    .map((s) => {
      const date = s.publishedAt?.slice(0, 10) ?? "undated";
      return `- [${date}] ${s.title}${s.snippet ? ` — ${s.snippet}` : ""}`;
    })
    .join("\n");
  return `\n\nRecent signals about this investor (a timely, specific hook):\n${items}`;
}

function meetingsBlock(meetings: Meeting[]): string {
  if (meetings.length === 0) return "";
  const items = meetings
    .slice(0, MAX_MEETINGS)
    .map((m) => {
      const date = m.date?.slice(0, 10) ?? "undated";
      const what = m.title || m.summary || "conversation";
      return `- [${date}] ${what}${m.summary && m.summary !== what ? ` — ${m.summary}` : ""}`;
    })
    .join("\n");
  return `\n\nPrior conversations with this investor (reference the most recent one specifically):\n${items}`;
}

function objectionsBlock(objections: Objection[]): string {
  if (objections.length === 0) return "";
  const items = objections
    .slice(0, MAX_OBJECTIONS)
    .map((o) => `- ${o.detail}${o.category ? ` (${o.category})` : ""}`)
    .join("\n");
  return `\n\nConcerns this investor raised (you may address ONE directly, only if you have a real, specific answer):\n${items}`;
}

/** Kind-specific brief: what this email is and the single ask it should land on. */
function kindBrief(kind: OutreachKind): string {
  if (kind === "intro-request") {
    return [
      "This is a first-touch note to an investor you have not spoken with yet.",
      "Open with the specific reason THIS investor — not investors in general — should care: their stated thesis, a portfolio company in your space, their stage/check fit, or a recent signal above.",
      "One or two sentences on what you're building and the single sharpest piece of traction or insight. No metrics you weren't given.",
      "Close with one low-friction ask: a short call. Make it easy to say yes to.",
      "Target 60–90 words in the body. Shorter is better.",
    ].join(" ");
  }
  return [
    "This is a follow-up to an investor you've already been in contact with.",
    "Reference the last real touchpoint specifically (a meeting, a thread, a question they asked) — it must read like you remember the conversation, not a template.",
    "Lead with what's new and relevant to them since you last spoke: progress, a milestone, an answer to a concern they raised.",
    "Close with one clear next step.",
    "Target 70–120 words in the body.",
  ].join(" ");
}

export async function generateOutreachEmail(
  inv: Investor,
  ctx: OutreachContext,
): Promise<GeneratedEmail | null> {
  const product = readProductContext();
  const productSection = product.text
    ? `Here is the founder's company context, from their workspace docs. Draw the substance of the email from this — never invent facts, metrics, or milestones that aren't here:\n\n${product.text}`
    : "No company docs are available. Keep the email anchored on the investor's side (their thesis, portfolio, stage fit, recent activity) and the ask. Do NOT invent product details, metrics, or milestones — write what a founder could truthfully say with no specifics, and keep it short.";

  const raiseLine =
    ctx.roundName != null
      ? `The founder is raising their ${ctx.roundName}${ctx.gap > 0 ? ` (about ${usdCompact(ctx.gap)} left to close)` : ""}. The dollar figure is YOUR context only — do not put fundraising amounts or "we're raising" urgency in the email.`
      : "The founder is raising a round. Do not put fundraising amounts or urgency in the email.";

  // A regenerate steer from the founder — honored over defaults, but never over
  // the voice/ban-list guardrails below (which still come last and bind).
  const steeringLine = ctx.instruction?.trim()
    ? `REVISION STEERING (the founder asked for this change — honor it, but keep every VOICE & RULES guardrail below):\n${ctx.instruction.trim()}`
    : null;

  // Address a specific person when one was picked — greeting only; the email is
  // still about the firm. No recipient → keep the existing org-level greeting.
  const recipientLine = ctx.recipient
    ? `Address this email to ${ctx.recipient.name}${ctx.recipient.role ? ` (${ctx.recipient.role})` : ""} — open with a greeting using their first name. Everything else stays about the firm.`
    : null;

  const system = [
    "You are drafting an outreach email that will be sent under a startup founder's own name to a specific investor. You are not a marketer and not an assistant — you are the founder, writing fast and direct.",
    productSection,
    raiseLine,
    kindBrief(ctx.kind),
    ...(recipientLine ? [recipientLine] : []),
    ...(steeringLine ? [steeringLine] : []),
    // The guardrails — what separates a real founder note from generic spam.
    [
      "VOICE & RULES (strict):",
      "- Founder voice: first person, plain, direct. Like a smart, busy person wrote it in two minutes — not a press release.",
      "- Hyper-targeted: at least one concrete, specific reference to THIS investor (their thesis, a portfolio company, their check/stage, or a signal above). If you have nothing specific, the email is too generic — make the one thing you do know carry it.",
      "- To the point: respect the word target. One ask. No throat-clearing, no recap of who they are back to them.",
      "- Ban list — never use: 'I hope this email finds you well', 'reach out', 'touch base', 'circle back', 'synergy', 'leverage', 'game-changing', 'revolutionary', 'disrupt', 'cutting-edge', 'unprecedented', 'excited to', 'passionate about', 'in today's world', or any filler flattery.",
      "- No salesy hype, no buzzword stacks, no exclamation points. Confidence is in specifics, not adjectives.",
      "- Subject line: 3–6 words, lowercase-leaning, specific to the content. Not 'Investment opportunity' or 'Quick intro'.",
      "- Never fabricate facts, numbers, traction, mutual connections, or a signature. If you don't have a fact, leave it out rather than invent or use a [bracketed placeholder].",
      "- End the body with a plain sign-off line (e.g. 'Best,') but DO NOT invent the founder's name — stop at the sign-off so the founder adds it.",
    ].join("\n"),
    'Output contract (strict): respond with ONLY a JSON object {"subject": string, "body": string}. The body is plain text with real line breaks (\\n). No markdown, no preamble, no commentary outside the JSON.',
  ].join("\n\n");

  const user = `Investor record:\n${investorBlock(inv)}${signalsBlock(ctx.signals)}${meetingsBlock(
    ctx.meetings,
  )}${objectionsBlock(ctx.objections)}\n\nWrite the email as JSON now.`;

  // This path historically threw on a missing key / API error (the caller's
  // try/catch surfaces the real message) and returned null on empty/unparseable
  // output — preserved here by rethrowing every non-parse failure.
  const result = await runJsonPrompt({ system, user, model: OUTREACH_MODEL, maxTokens: 1024 });
  if (!result.ok) {
    if (result.reason === "parse") return null;
    throw result.reason === "api" ? result.error : new Error("ANTHROPIC_API_KEY is not set.");
  }

  const parsed = result.data;
  const subject = typeof parsed.subject === "string" ? parsed.subject.trim() : "";
  const body = typeof parsed.body === "string" ? parsed.body.trim() : "";
  if (!subject || !body) return null;
  return { subject, body };
}
