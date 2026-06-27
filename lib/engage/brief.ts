import { db } from "../../db";
import { investors, scenarios, type Investor } from "../../db/schema";
import { readProductContext } from "../ai/product-context";
import { readVoiceGuide } from "../ai/voice";
import { normalizeHandle } from "../integrations/match";
import { liveRaise, activeScenario } from "../round/raise";
import { readEngageConfig } from "../twitter/config";

/**
 * The Engage "founder brief" — one structured context object shared by every LLM
 * step in the feed (query planning, the post judge, topic synthesis, reply
 * drafting). Before this, each step independently read company docs and NONE saw
 * the raise stage/target or the target-investor theses — so acquisition and
 * judging had no idea what THIS founder is actually raising or who they're
 * trying to reach. The brief plumbs that context once.
 *
 * Composed entirely from existing readers (no new founder input):
 *   - company/product narrative  → readProductContext()  (company/*.md)
 *   - structured raise facts      → liveRaise(activeScenario())
 *   - target-investor digest      → investors table (tier A/B + starred)
 *   - voice                       → readVoiceGuide()       (company/voice.md)
 *
 * `prompt` is the token-capped, prompt-ready serialization; the structured
 * fields are there for callers that want to branch on them (e.g. stage gating).
 */

/** Keep the product slice small — it rides into every Engage LLM call. */
const MAX_PRODUCT_CHARS = 7_000;
/** Cap the investor digest so a large pipeline can't blow the prompt budget. */
const MAX_INVESTORS = 40;
const MAX_ABOUT_CHARS = 220;
const MAX_BETS_CHARS = 160;

export type BriefInvestor = {
  handle: string;
  name: string;
  tier: string | null;
  type: string | null;
  stage: string | null;
  about: string | null;
  notableBets: string | null;
  starred: boolean;
};

export type EngageBrief = {
  product: string;
  voice: string;
  raise: {
    round: string | null;
    stage: string | null;
    target: number | null;
    securedCount: number;
  } | null;
  sectorTerms: string[];
  investors: BriefInvestor[];
  /** Prompt-ready, token-capped serialization of everything above. */
  prompt: string;
};

function clip(s: string | null, n: number): string | null {
  if (!s) return null;
  const t = s.trim();
  if (!t) return null;
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

/** Tier-A/B and starred investors with an X handle — the accounts to weight. */
function briefInvestors(rows: Investor[]): BriefInvestor[] {
  return rows
    .filter((r) => {
      const h = normalizeHandle(r.xHandle);
      if (!h) return false;
      return r.starred || r.tier === "A" || r.tier === "B";
    })
    .sort(
      (a, b) =>
        Number(b.starred) - Number(a.starred) ||
        (a.tier ?? "Z").localeCompare(b.tier ?? "Z") ||
        (a.rank ?? 9999) - (b.rank ?? 9999),
    )
    .slice(0, MAX_INVESTORS)
    .map((r) => ({
      handle: normalizeHandle(r.xHandle),
      name: r.name,
      tier: r.tier,
      type: r.type,
      stage: r.stage,
      about: clip(r.about, MAX_ABOUT_CHARS),
      notableBets: clip(r.notableBets, MAX_BETS_CHARS),
      starred: r.starred,
    }));
}

function serialize(b: Omit<EngageBrief, "prompt">): string {
  const parts: string[] = [];

  if (b.product) parts.push(`COMPANY & PRODUCT:\n${b.product.slice(0, MAX_PRODUCT_CHARS)}`);

  if (b.raise) {
    const bits = [
      b.raise.round && `round: ${b.raise.round}`,
      b.raise.stage && `stage: ${b.raise.stage}`,
      b.raise.target != null && `target: $${b.raise.target.toLocaleString("en-US")}`,
      `${b.raise.securedCount} check${b.raise.securedCount === 1 ? "" : "s"} secured`,
    ].filter(Boolean);
    if (bits.length) parts.push(`RAISE:\n${bits.join(" · ")}`);
  }

  if (b.sectorTerms.length) parts.push(`SECTOR FOCUS: ${b.sectorTerms.join(", ")}`);

  if (b.investors.length) {
    const lines = b.investors.map((i) => {
      const meta = [
        i.tier ? `tier ${i.tier}` : null,
        i.type,
        i.stage ? `stage: ${i.stage}` : null,
        i.about ? `thesis: ${i.about}` : null,
        i.notableBets ? `bets: ${i.notableBets}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return `@${i.handle} — ${i.name}${meta ? ` · ${meta}` : ""}`;
    });
    parts.push(
      `TARGET INVESTORS (accounts to weight heavily; replies to these matter most):\n${lines.join("\n")}`,
    );
  }

  return parts.join("\n\n");
}

/**
 * Build the shared brief for the active workspace. Cheap (a couple of indexed
 * reads + two file reads); callers may build it once per sync and pass it down.
 */
export function buildEngageBrief(): EngageBrief {
  const product = readProductContext().text;
  const voice = readVoiceGuide();
  const cfg = readEngageConfig();

  const scenarioRows = db.select().from(scenarios).all();
  const live = liveRaise(activeScenario(scenarioRows));
  const raise = live.round
    ? {
        round: live.round.name ?? null,
        stage: live.round.stage ?? null,
        target: live.round.targetAmount ?? null,
        securedCount: live.securedCount,
      }
    : null;

  const investorRows = db.select().from(investors).all();
  const briefInv = briefInvestors(investorRows);

  const base = { product, voice, raise, sectorTerms: cfg.sectorTerms, investors: briefInv };
  return { ...base, prompt: serialize(base) };
}
