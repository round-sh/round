import { getAnthropic, hasAnthropicKey, TALKING_POINTS_MODEL } from "./anthropic";
import { readProductContext } from "./product-context";

/**
 * LLM-synthesized "Trending topics" for the Engage feed — a curated list (like X's
 * Trending, but tailored to the founder's product/industry) drawn from what their
 * network is actually posting. Replaces mechanical n-gram extraction, which was
 * lexical tag-soup. Same shape as lib/ai/x-judge.ts: one batched Sonnet call,
 * grounded in product context, gated behind the Anthropic key (no key → []).
 *
 * The model only returns post INDICES per topic; the caller maps those back to
 * real posts and derives the "who's discussing" handles — so a handle can never
 * be hallucinated.
 */

export type TopicInputPost = {
  index: number;
  handle: string | null;
  isInvestor: boolean;
  text: string;
};

export type SynthTopic = {
  title: string;
  summary: string;
  angle: string;
  postIndices: number[];
};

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

export async function synthesizeTopics(posts: TopicInputPost[]): Promise<SynthTopic[]> {
  if (!hasAnthropicKey() || posts.length === 0) return [];

  const product = readProductContext();
  const productSection = product.text
    ? `The founder's company context — frame topics to THIS product/industry and judge relevance against it:\n\n${product.text}`
    : "No company docs available; the founder is an early-stage technical founder in AI infra / agents / dev tools. Frame topics to that space.";

  const system = [
    "You curate a “Trending in your network” list for a founder, like X's Trending sidebar but tailored to their product and industry. The posts below are from the founder's target investors and tracked industry voices.",
    productSection,
    [
      "Identify the 5–8 most significant TOPICS being discussed that are relevant to the founder's space. A topic is a real theme (e.g. 'The agent world-model debate', 'Inference cost pressure'), NOT a keyword.",
      "For each topic return:",
      "- title: a crisp headline, ≤6 words, like a trend label.",
      "- summary: 1–2 sentences on what's being said AND why it matters to this founder.",
      "- angle: one sharp, specific take THIS founder could post about the topic (their unique POV).",
      "- postIndices: the indices of the input posts that belong to this topic (at least 1).",
      "Skip generic startup/VC/fundraising chatter and motivational fluff. Favor substantive, product-relevant themes. Rank by significance to the founder (most significant first).",
    ].join("\n"),
    'Output contract (strict): respond with ONLY a JSON array, ranked, each {"title": string, "summary": string, "angle": string, "postIndices": number[]}. No prose outside the JSON.',
  ].join("\n\n");

  const user = JSON.stringify(
    posts.map((p) => ({ i: p.index, handle: p.handle, investor: p.isInvestor, text: p.text.slice(0, 280) })),
  );

  const response = await getAnthropic().messages.create({
    model: TALKING_POINTS_MODEL,
    max_tokens: 2048,
    system,
    messages: [{ role: "user", content: `Posts from the network:\n${user}\n\nReturn the ranked JSON array now.` }],
  });

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  const arr = extractArray(text);
  if (!arr) return [];

  const valid = new Set(posts.map((p) => p.index));
  const out: SynthTopic[] = [];
  for (const raw of arr) {
    const r = raw as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim() : "";
    if (!title) continue;
    const postIndices = Array.isArray(r.postIndices)
      ? r.postIndices.filter((n): n is number => typeof n === "number" && valid.has(n))
      : [];
    out.push({
      title: title.slice(0, 80),
      summary: typeof r.summary === "string" ? r.summary.trim().slice(0, 320) : "",
      angle: typeof r.angle === "string" ? r.angle.trim().slice(0, 240) : "",
      postIndices,
    });
  }
  return out;
}
