import type { Investor, InvestorSignal } from "@/db/schema";

import { TALKING_POINTS_MODEL } from "./anthropic";
import { readProductContext } from "./product-context";
import { runTextPrompt } from "./run";

/**
 * Generate tailored outreach talking points for one investor. One non-streaming
 * call; output is plain newline-separated lines because that is the storage
 * contract of investors.talkingPoints (rendered verbatim into the markdown
 * profile by writeInvestorProfile).
 */

const MAX_SIGNALS = 8;

/** Shared "investor record" prompt block — also feeds the signals digest. */
export function investorBlock(inv: Investor): string {
  const lines: Array<[string, string | number | null]> = [
    ["Name", inv.name],
    ["Type", inv.type],
    ["Tier", inv.tier],
    ["About", inv.about],
    ["HQ", inv.hq],
    ["Stage focus", inv.stage],
    ["Check size", inv.checkSize],
    ["Leads round", inv.leadsRound],
    ["Fund vintage", inv.fundVintage],
    ["Fit (1-10)", inv.fit],
    ["Why fit", inv.whyFit],
    ["Notable bets", inv.notableBets],
    ["Warm path", inv.warmPath],
    ["Contact", inv.contact],
    ["Pipeline status", inv.status],
    ["Last contact", inv.lastContactAt],
    ["Notes", inv.notes],
  ];
  return lines
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function signalsBlock(signals: InvestorSignal[]): string {
  if (signals.length === 0) return "";
  const items = signals
    .slice(0, MAX_SIGNALS)
    .map((s) => {
      const date = s.publishedAt?.slice(0, 10) ?? "undated";
      return `- [${date}] ${s.title}${s.snippet ? ` — ${s.snippet}` : ""}${s.url ? ` (${s.url})` : ""}`;
    })
    .join("\n");
  return `\n\nRecent signals about this investor:\n${items}`;
}

export async function generateTalkingPoints(
  inv: Investor,
  signals: InvestorSignal[],
): Promise<string> {
  const product = readProductContext();
  const productSection = product.text
    ? `Here is the founder's company context, from their workspace docs:\n\n${product.text}`
    : "No company docs are available — keep the points investor-side (their thesis, portfolio, stage/check fit, recent activity) and leave product tie-ins generic.";

  const system = [
    "You are a fundraising chief of staff preparing a founder for outreach to one specific investor.",
    productSection,
    "Output contract (strict): 5-8 talking points, one per line, plain text.",
    "No numbering, no bullets, no headers, no preamble, no closing remarks — the lines are stored verbatim as newline-separated bullets.",
    "Each point must be specific to THIS investor — their thesis, portfolio companies, check size/stage fit, fund vintage, or recent signals — and phrased as something the founder can actually say in a meeting or email.",
    "Never invent facts about the investor; only use what is provided.",
  ].join("\n\n");

  const user = `Investor record:\n${investorBlock(inv)}${signalsBlock(signals)}\n\nWrite the talking points now.`;

  // Caller gates on hasAnthropicKey() and treats empty text as a soft failure; an
  // API error still propagates to its try/catch — rethrow it, return text otherwise.
  const result = await runTextPrompt({ system, user, model: TALKING_POINTS_MODEL, maxTokens: 1024 });
  if (!result.ok) {
    if (result.reason === "api") throw result.error;
    return "";
  }
  return result.data;
}
