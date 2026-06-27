import type { Investor, InvestorSignal } from "@/db/schema";
import { getAnthropic, TALKING_POINTS_MODEL } from "@/lib/ai/anthropic";
import { readProductContext } from "@/lib/ai/product-context";
import { getExa } from "@/lib/exa/client";

/**
 * Single-investor enrichment via Exa's fast `answer` endpoint (not Websets —
 * those are the minutes-long bulk discovery surface; this is the interactive
 * seconds-long path behind the enrich stepper). Server-only.
 *
 * Every value that comes back is untrusted twice over: Exa's `outputSchema`
 * is best-effort (the answer may be prose), and the research JSON round-trips
 * through the client between stepper steps. `buildEnrichmentPatch` is the
 * single chokepoint that sanitizes both — only allowlisted keys with validated
 * values ever reach a proposal payload.
 */

export type FundResearch = {
  hq?: string;
  stage?: string;
  checkSize?: string;
  leadsRound?: string;
  notableBets?: string;
  fundVintage?: string;
  website?: string;
  linkedin?: string;
  xHandle?: string;
};

export type ResearchedPerson = {
  name: string;
  email?: string;
  role?: string;
  linkedin?: string;
  xHandle?: string;
};

export type PeopleResearch = {
  contact?: string;
  warmPath?: string;
  /** Structured people parsed from the Exa answer — become contacts.add proposals. */
  people?: ResearchedPerson[];
};

export type AiSynthesis = {
  about?: string;
  whyFit?: string;
  fit?: number;
  talkingPoints?: string;
};

/** Hostname of the investor's site, used to disambiguate common fund names. */
function siteHost(inv: Investor): string | null {
  const url = inv.website ?? inv.link;
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function descriptor(inv: Investor): string {
  return inv.type === "Angel" ? "angel investor" : "venture capital fund";
}

/** Parse an Exa answer into a plain object, tolerating prose / JSON-in-string. */
function answerObject(answer: unknown): Record<string, unknown> {
  if (answer && typeof answer === "object") return answer as Record<string, unknown>;
  if (typeof answer === "string") {
    try {
      const parsed = JSON.parse(answer);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      /* prose answer — nothing structured to extract */
    }
  }
  return {};
}

const UNKNOWN_VALUES = new Set(["unknown", "n/a", "na", "none", "null", "-", "—"]);

/** A trimmed, bounded string — or undefined for empty/unknown-ish answers. */
function cleanStr(value: unknown, maxLen = 500): string | undefined {
  if (typeof value !== "string") return undefined;
  // Exa sometimes returns a literally quoted value ('""', '"San Francisco"').
  const s = value.trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (!s || UNKNOWN_VALUES.has(s.toLowerCase())) return undefined;
  // Exa narrates absence instead of omitting ("Not explicitly provided in
  // sources…", "Not publicly listed") — treat any leading "not …" as unknown.
  if (/^not\s/i.test(s)) return undefined;
  if (s.length <= maxLen) return s;
  // Over-long prose: cut at a word boundary instead of mid-word.
  const cut = s.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Normalize a prose leads-round answer to the canonical vocabulary. */
function cleanLeadsRound(value: unknown): string | undefined {
  const s = cleanStr(value, 200)?.toLowerCase();
  if (!s) return undefined;
  if (s.startsWith("yes (small)") || s.startsWith("yes, small")) return "Yes (small)";
  if (s.startsWith("yes")) return "Yes";
  if (s.startsWith("some")) return "Some";
  if (s.startsWith("no")) return "No";
  return undefined;
}

function cleanUrl(value: unknown): string | undefined {
  const s = cleanStr(value, 300);
  if (!s || !/^https?:\/\//i.test(s)) return undefined;
  try {
    new URL(s);
    return s;
  } catch {
    return undefined;
  }
}

/** Normalize an X handle from "@h", "h", or a full x.com/twitter.com URL. */
export function normalizeXHandle(value: unknown): string | undefined {
  return cleanHandle(value);
}

function cleanHandle(value: unknown): string | undefined {
  const s = cleanStr(value, 50);
  if (!s) return undefined;
  // Accept "@handle", "handle", or a full x.com/twitter.com URL.
  const fromUrl = s.match(/(?:x|twitter)\.com\/(@?[A-Za-z0-9_]{1,15})/i)?.[1];
  const handle = (fromUrl ?? s).replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : undefined;
}

function cleanFit(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 10) return undefined;
  return n;
}

function citationUrls(citations: unknown): string[] {
  if (!Array.isArray(citations)) return [];
  return citations
    .map((c) => (c && typeof c === "object" ? (c as { url?: unknown }).url : undefined))
    .filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u));
}

/** Fund/angel profile facts via one Exa answer call (~3-8s). */
export async function researchFund(
  inv: Investor,
): Promise<{ research: FundResearch; sources: string[] }> {
  const host = siteHost(inv);
  const query =
    `Key facts about ${inv.name}${host ? ` (${host})` : ""}, the ${descriptor(inv)}: ` +
    "headquarters as 'City, Country'; investment stage focus (Pre-seed, Seed, Series A, or Multi-stage); " +
    "typical check size as a dollar range; whether they lead rounds (Yes, Yes (small), Some, or No); " +
    "3-5 notable portfolio companies, comma-separated; most recent fund name, size and year raised; " +
    "official website URL; LinkedIn page URL; X/Twitter handle. " +
    "If a fact is not known from the sources, use an empty string for that field.";

  const response = await getExa().answer(query, {
    text: false,
    outputSchema: {
      type: "object",
      properties: {
        hq: { type: "string", description: "Headquarters as 'City, Country'" },
        stage: { type: "string", description: "Investment stage focus" },
        checkSize: { type: "string", description: "Typical check size, e.g. '$250k-$1M'" },
        leadsRound: { type: "string", description: "Yes, Yes (small), Some, or No" },
        notableBets: { type: "string", description: "3-5 portfolio companies, comma-separated" },
        fundVintage: { type: "string", description: "e.g. 'Fund III, $80M, 2024'" },
        website: { type: "string", description: "Official website URL" },
        linkedin: { type: "string", description: "LinkedIn page URL" },
        xHandle: { type: "string", description: "X/Twitter handle without @" },
      },
    },
  });

  const raw = answerObject(response.answer);
  const research: FundResearch = {
    hq: cleanStr(raw.hq, 80),
    stage: cleanStr(raw.stage, 100),
    checkSize: cleanStr(raw.checkSize, 100),
    leadsRound: cleanLeadsRound(raw.leadsRound),
    notableBets: cleanStr(raw.notableBets, 200),
    fundVintage: cleanStr(raw.fundVintage, 120),
    website: cleanUrl(raw.website),
    linkedin: cleanUrl(raw.linkedin),
    xHandle: cleanHandle(raw.xHandle),
  };
  return { research, sources: citationUrls(response.citations) };
}

/** Key people / best contact via one Exa answer call (~3-8s). */
export async function researchPeople(
  inv: Investor,
): Promise<{ people: PeopleResearch; sources: string[] }> {
  const host = siteHost(inv);
  const query =
    `Who are the key partners at ${inv.name}${host ? ` (${host})` : ""}, the ${descriptor(inv)}? ` +
    "List up to 4 relevant people for an early-stage founder to approach, each with full name, " +
    "role/title, public email if listed, LinkedIn URL, and X/Twitter handle if public. Also give the single best publicly " +
    "listed contact (a partner's email or the firm's investments email) and one sentence on which " +
    "partner to approach and why. If a fact is not known from the sources, use an empty string.";

  const response = await getExa().answer(query, {
    text: false,
    outputSchema: {
      type: "object",
      properties: {
        contact: { type: "string", description: "Best public email, or partner name if no email is public" },
        warmPath: { type: "string", description: "One sentence: which partner to approach and why" },
        people: {
          type: "array",
          description: "Up to 4 relevant people to reach at this org",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Full name" },
              role: { type: "string", description: "Role / title" },
              email: { type: "string", description: "Public email, if listed" },
              linkedin: { type: "string", description: "LinkedIn profile URL" },
              xHandle: { type: "string", description: "X/Twitter handle without @, if public" },
            },
          },
        },
      },
    },
  });

  const raw = answerObject(response.answer);
  const people: PeopleResearch = {
    contact: cleanStr(raw.contact, 120),
    warmPath: cleanStr(raw.warmPath, 300),
    people: cleanPeople(raw.people),
  };
  return { people, sources: citationUrls(response.citations) };
}

/** Sanitize the researched people array — keep only real-looking names. */
function cleanPeople(value: unknown): ResearchedPerson[] {
  if (!Array.isArray(value)) return [];
  const out: ResearchedPerson[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const name = cleanStr(r.name, 80);
    // A person needs a real two-token name; a lone role/email isn't a contact.
    if (!name || name.split(/\s+/).filter(Boolean).length < 2) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const email = cleanStr(r.email, 120);
    out.push({
      name,
      role: cleanStr(r.role, 80),
      // Only keep a syntactically valid email.
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.toLowerCase() : undefined,
      linkedin: cleanUrl(r.linkedin),
      xHandle: cleanHandle(r.xHandle),
    });
    if (out.length >= 4) break;
  }
  return out;
}

const MAX_SIGNALS = 8;

/** Extract the first JSON object from a model reply (tolerates ``` fences). */
function extractJson(text: string): Record<string, unknown> | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Sonnet synthesis of the founder-facing analysis fields, grounded in the
 * product context + the fresh research. Returns {} on any parse failure —
 * a sparse patch beats a wrong one.
 */
export async function synthesizeFit(
  inv: Investor,
  research: FundResearch | null,
  people: PeopleResearch | null,
  signals: InvestorSignal[],
): Promise<AiSynthesis> {
  const product = readProductContext();
  const productSection = product.text
    ? `Here is the founder's company context, from their workspace docs:\n\n${product.text}`
    : "No company docs are available — judge fit on investor-side facts only and keep product tie-ins generic.";

  const facts: string[] = [];
  const record: Array<[string, string | number | null]> = [
    ["Name", inv.name],
    ["Type", inv.type],
    ["Tier", inv.tier],
    ["HQ", research?.hq ?? inv.hq],
    ["Stage focus", research?.stage ?? inv.stage],
    ["Check size", research?.checkSize ?? inv.checkSize],
    ["Leads round", research?.leadsRound ?? inv.leadsRound],
    ["Fund vintage", research?.fundVintage ?? inv.fundVintage],
    ["Notable bets", research?.notableBets ?? inv.notableBets],
    ["Contact", people?.contact ?? inv.contact],
    ["Warm path", people?.warmPath ?? inv.warmPath],
    ["Notes", inv.notes],
  ];
  for (const [k, v] of record) if (v != null && v !== "") facts.push(`${k}: ${v}`);

  const signalLines = signals
    .slice(0, MAX_SIGNALS)
    .map((s) => `- [${s.publishedAt?.slice(0, 10) ?? "undated"}] ${s.title}${s.snippet ? ` — ${s.snippet}` : ""}`)
    .join("\n");

  const system = [
    "You are a fundraising chief of staff evaluating one specific investor for a founder's round.",
    productSection,
    'Output contract (strict): a single JSON object, nothing else, shaped exactly as {"about": string, "whyFit": string, "fit": number, "talkingPoints": string}.',
    "about: 2-3 sentences, an executive description of the investor themselves — who they are, scale and vintage, thesis and stage focus, how they invest. Neutral and fund-side: do NOT mention the founder's company here; whyFit owns that lens.",
    "whyFit: 1-2 sentences on why this investor fits (or doesn't) this company and round.",
    "fit: an integer 1-10.",
    "talkingPoints: 5-8 talking points as newline-separated plain-text lines — no numbering, no bullets, no headers; the lines are stored verbatim.",
    "Each talking point must be specific to THIS investor and phrased as something the founder can say in a meeting or email.",
    "Never invent facts about the investor; only use what is provided.",
  ].join("\n\n");

  const user = `Investor record:\n${facts.join("\n")}${
    signalLines ? `\n\nRecent signals about this investor:\n${signalLines}` : ""
  }\n\nWrite the JSON now.`;

  const response = await getAnthropic().messages.create({
    model: TALKING_POINTS_MODEL,
    max_tokens: 1024,
    system,
    messages: [{ role: "user", content: user }],
  });

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  const parsed = extractJson(text);
  if (!parsed) return {};
  return {
    about: cleanStr(parsed.about, 600),
    whyFit: cleanStr(parsed.whyFit, 600),
    fit: cleanFit(parsed.fit),
    talkingPoints: cleanStr(parsed.talkingPoints, 2000),
  };
}

type PatchValue = string | number;

/**
 * Collapse research + synthesis into the proposal patch: allowlisted keys only,
 * every value re-sanitized (the research objects round-tripped through the
 * client), empties and values identical to the current row dropped.
 */
export function buildEnrichmentPatch(
  inv: Investor,
  research: FundResearch | null,
  people: PeopleResearch | null,
  ai: AiSynthesis,
): Record<string, PatchValue> {
  const candidates: Record<string, PatchValue | undefined> = {
    hq: cleanStr(research?.hq, 80),
    stage: cleanStr(research?.stage, 100),
    checkSize: cleanStr(research?.checkSize, 100),
    leadsRound: cleanLeadsRound(research?.leadsRound),
    notableBets: cleanStr(research?.notableBets, 200),
    fundVintage: cleanStr(research?.fundVintage, 120),
    website: cleanUrl(research?.website),
    linkedin: cleanUrl(research?.linkedin),
    xHandle: cleanHandle(research?.xHandle),
    // `contact` (free-text) is no longer written — structured people land as
    // separate contacts.add proposals (see composeEnrichmentAction). `warmPath`
    // stays: it's org-level "who to approach and why", not a person record.
    warmPath: cleanStr(people?.warmPath, 300),
    about: cleanStr(ai.about, 600),
    whyFit: cleanStr(ai.whyFit, 600),
    fit: cleanFit(ai.fit),
    talkingPoints: cleanStr(ai.talkingPoints, 2000),
  };

  const patch: Record<string, PatchValue> = {};
  for (const [key, value] of Object.entries(candidates)) {
    if (value === undefined) continue;
    const current = inv[key as keyof Investor];
    if (current === value) continue;
    patch[key] = value;
  }
  return patch;
}
