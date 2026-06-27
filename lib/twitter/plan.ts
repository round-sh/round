import { getAnthropic, hasAnthropicKey, TALKING_POINTS_MODEL } from "../ai/anthropic";
import type { EngageBrief } from "../engage/brief";
import { normalizeHandle } from "../integrations/match";

/**
 * The acquisition planner — the fix for "the feed only knows people you've
 * already told it about." Given the founder brief (company, raise, sector, target
 * investors), one Sonnet call plans WHAT to pull from X this cycle:
 *
 *   - topicQueries: X recent-search boolean queries that capture what the
 *     founder's SPACE is discussing right now + fundraise/open-door signals
 *     scoped to that space. These drive trends from the whole field, not just
 *     the CRM's own tweets.
 *   - candidateVoices: relevant industry accounts worth tracking that aren't
 *     already target investors. The caller resolves + PROPOSES these (the
 *     founder approves) — discovery without auto-following anyone.
 *
 * Gated behind the Anthropic key (no key → empty plan → unchanged behavior).
 * Output is validated/sanitized here so a malformed query can't reach the X API.
 */

export type PlannedTopic = { label: string; query: string };
export type CandidateVoice = { handle: string; why: string };
export type AcquisitionPlan = { topicQueries: PlannedTopic[]; candidateVoices: CandidateVoice[] };

const MAX_QUERY_CHARS = 480; // X recent-search caps at 512; leave headroom for filters

/** Ensure a planned query is a safe, cheap X recent-search (en, no retweets). */
function sanitizeQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let q = raw.trim();
  if (!q) return null;
  // Strip any stray surrounding quotes the model may add around the whole query.
  q = q.replace(/^["']|["']$/g, "").trim();
  if (!/-is:retweet/.test(q)) q += " -is:retweet";
  if (!/\blang:/.test(q)) q += " lang:en";
  q = q.replace(/\s+/g, " ").trim();
  if (q.length > MAX_QUERY_CHARS) return null; // too long → drop rather than truncate into invalid syntax
  return q;
}

function extractObject(text: string): Record<string, unknown> | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function planXAcquisition(
  brief: EngageBrief,
  opts: { topicCount?: number; voiceCount?: number } = {},
): Promise<AcquisitionPlan> {
  if (!hasAnthropicKey()) return { topicQueries: [], candidateVoices: [] };
  const topicCount = opts.topicCount ?? 8;
  const voiceCount = opts.voiceCount ?? 8;

  const briefSection = brief.prompt
    ? brief.prompt
    : "No company docs available; assume an early-stage technical founder building in AI infra / agents / dev tools.";

  const system = [
    "You plan what a founder's X-engagement feed should PULL from the X API this cycle. The founder is raising a round and wants to (a) see what their SPACE is actually discussing and (b) find high-signal posts where an early, substantive reply gets them on the radar of people who matter (target investors and relevant builders/voices).",
    `THE FOUNDER BRIEF:\n${briefSection}`,
    [
      `Produce TWO things, grounded strictly in the brief:`,
      "",
      `1. topicQueries (${topicCount} max): X recent-search boolean queries that surface what the founder's space is discussing now, plus fundraise/open-door signals scoped to that space. Each query must be VALID X recent-search syntax. Use quoted phrases, OR groups, and parentheses. Keep each focused on ONE theme. Do NOT add lang: or -is:retweet (added automatically). Examples of good queries for an AI-agents-infra founder:`,
      `   - ("agent memory" OR "world model" OR "belief state") (agents OR llm)`,
      `   - ("raising" OR "new fund" OR "now investing") ("ai infra" OR agents OR "dev tools")`,
      `   - ("eval" OR "evals") (agents OR llm) (broke OR regression OR "silent failure")`,
      `   Make them specific to THIS founder's space and thesis — not generic startup/VC chatter.`,
      "",
      `2. candidateVoices (${voiceCount} max): X handles (without @) of real, relevant industry voices — builders, researchers, operators, or investors in this exact space — worth TRACKING for engagement. Exclude anyone already listed as a target investor in the brief. Only suggest handles you are confident actually exist. For each give a ≤10-word reason.`,
    ].join("\n"),
    'Output contract (strict): respond with ONLY a JSON object {"topicQueries": [{"label": string, "query": string}], "candidateVoices": [{"handle": string, "why": string}]}. No prose outside the JSON.',
  ].join("\n\n");

  const response = await getAnthropic().messages.create({
    model: TALKING_POINTS_MODEL,
    max_tokens: 1536,
    system,
    messages: [{ role: "user", content: "Return the acquisition plan JSON now." }],
  });

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  const obj = extractObject(text);
  if (!obj) return { topicQueries: [], candidateVoices: [] };

  // Handles already claimed by a target investor — never propose tracking them.
  const investorHandles = new Set(brief.investors.map((i) => normalizeHandle(i.handle)).filter(Boolean));

  const topicQueries: PlannedTopic[] = [];
  const seenQ = new Set<string>();
  if (Array.isArray(obj.topicQueries)) {
    for (const raw of obj.topicQueries) {
      const r = raw as Record<string, unknown>;
      const query = sanitizeQuery(r.query);
      if (!query || seenQ.has(query)) continue;
      seenQ.add(query);
      const label = typeof r.label === "string" && r.label.trim() ? r.label.trim().slice(0, 60) : query.slice(0, 60);
      topicQueries.push({ label, query });
      if (topicQueries.length >= topicCount) break;
    }
  }

  const candidateVoices: CandidateVoice[] = [];
  const seenH = new Set<string>();
  if (Array.isArray(obj.candidateVoices)) {
    for (const raw of obj.candidateVoices) {
      const r = raw as Record<string, unknown>;
      const handle = normalizeHandle(typeof r.handle === "string" ? r.handle : null);
      if (!handle || seenH.has(handle) || investorHandles.has(handle)) continue;
      seenH.add(handle);
      candidateVoices.push({
        handle,
        why: typeof r.why === "string" ? r.why.trim().slice(0, 80) : "",
      });
      if (candidateVoices.length >= voiceCount) break;
    }
  }

  return { topicQueries, candidateVoices };
}
