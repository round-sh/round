import type { Investor, InvestorSignal } from "@/db/schema";

import { TALKING_POINTS_MODEL } from "./anthropic";
import { investorBlock } from "./talking-points";
import { readProductContext } from "./product-context";
import { runTextPrompt } from "./run";

/**
 * Executive digest of an investor's signal feed: what's been happening in
 * their world lately, and whether any of it matters to the founder's raise.
 * One non-streaming call; output is markdown with inline [n] citations that
 * index into the numbered signal list the caller passed (so the caller must
 * use the same ordering it renders). Raw text out — empty string means
 * "no digest", and the caller treats that as a soft failure.
 */

export const MAX_DIGEST_SIGNALS = 20;

function numberedSignals(signals: InvestorSignal[]): string {
  return signals
    .slice(0, MAX_DIGEST_SIGNALS)
    .map((s, i) => {
      const date = s.publishedAt?.slice(0, 10) ?? "undated";
      const kind = s.kind ?? "other";
      return `[${i + 1}] ${date} (${kind}) ${s.title}${s.snippet ? ` — ${s.snippet}` : ""}${s.url ? ` (${s.url})` : ""}`;
    })
    .join("\n");
}

export async function generateSignalsDigest(
  inv: Investor,
  signals: InvestorSignal[],
): Promise<string> {
  const product = readProductContext();
  const productSection = product.text
    ? `Here is the founder's company context, from their workspace docs:\n\n${product.text}`
    : "No company docs are available — keep the relevance section grounded in the investor's relationship fields only, and say plainly when relevance can't be judged.";

  const system = [
    "You are a fundraising chief of staff writing a short executive digest of recent activity around one investor, for a founder currently raising a round.",
    productSection,
    "Output contract (strict): GitHub-flavored markdown, nothing else. Exactly two sections:",
    "**What's new** — 2-4 bullets synthesizing what has been happening in this investor's world across the signals (fund news, new investments, public posts). Group related signals into one storyline; do not restate headlines one-by-one.",
    "**Relevance to you** — 1-3 bullets on how (or whether) any of this matters to the founder's raise, grounded in the company context and the investor's relationship fields (pipeline status, warm path, fit notes). If nothing meaningfully relates, say so in one plain sentence — do not force relevance.",
    "Every factual claim must carry an inline citation like [2] or [2][5] matching the numbered signals provided. Only cite provided signals. Never invent facts.",
    "No preamble, no closing remarks, no headers other than the two bold labels. Keep the whole digest under 180 words.",
  ].join("\n\n");

  const user = `Investor record:\n${investorBlock(inv)}\n\nNumbered recent signals:\n${numberedSignals(signals)}\n\nWrite the digest now.`;

  // Caller gates on hasAnthropicKey() and treats "" as "no digest" (a soft failure);
  // an API error still propagates to its try/catch — rethrow it, return text otherwise.
  const result = await runTextPrompt({ system, user, model: TALKING_POINTS_MODEL, maxTokens: 768 });
  if (!result.ok) {
    if (result.reason === "api") throw result.error;
    return "";
  }
  return result.data;
}
