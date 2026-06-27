import { getAnthropic, hasAnthropicKey } from "./anthropic";

/**
 * One shared Anthropic call/parse/error path for the lib/ai/* modules. Every
 * feature here used to repeat the same four steps — messages.create, filter the
 * content blocks down to text and join, JSON.parse with a silent try/catch, and
 * (sometimes) a hasAnthropicKey() gate — copy-pasted with subtle drift. This
 * collapses that into:
 *
 *   - extractJson      : the single JSON-object extractor (was duplicated verbatim
 *                        in outreach-email.ts and x-engagement.ts).
 *   - runTextPrompt    : one non-streaming call → typed result carrying the raw
 *                        model text. Callers that post-process text their own way
 *                        (markdown digests, newline-bullets, JSON arrays) build on
 *                        this without re-implementing the call.
 *   - runJsonPrompt<T> : runTextPrompt + extractJson, for the modules that want a
 *                        single JSON object back.
 *
 * Results are a discriminated union so callers stop swallowing every failure mode
 * as one indistinguishable null:
 *   { ok: true, data } | { ok: false, reason: 'no-key' | 'api' | 'parse' }
 * Modules that historically returned null still can — `.ok ? ... : null` — but the
 * reason is now available when a caller wants to distinguish "no key configured"
 * from "the model returned junk".
 */

export type RunFailure =
  | { ok: false; reason: "no-key" }
  | { ok: false; reason: "api"; error: unknown }
  | { ok: false; reason: "parse" };

export type RunResult<T> = { ok: true; data: T } | RunFailure;

/**
 * Pull the first JSON object out of the model's reply. Consolidated from the two
 * identical copies in outreach-email.ts and x-engagement.ts — same regex, same
 * object-guard, same silent-catch behavior (matches enrichment's parser).
 */
export function extractJson(text: string): Record<string, unknown> | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

type PromptArgs = {
  system: string;
  user: string;
  model: string;
  maxTokens: number;
};

/**
 * One non-streaming Anthropic call. Gates on hasAnthropicKey() first, catches API
 * errors, and returns the joined-and-trimmed text of the response's text blocks —
 * the exact `content.filter(type==='text').map(text).join('').trim()` every module
 * was doing by hand.
 */
export async function runTextPrompt({
  system,
  user,
  model,
  maxTokens,
}: PromptArgs): Promise<RunResult<string>> {
  if (!hasAnthropicKey()) return { ok: false, reason: "no-key" };

  let text: string;
  try {
    const response = await getAnthropic().messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    });
    text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
  } catch (error) {
    return { ok: false, reason: "api", error };
  }

  return { ok: true, data: text };
}

/**
 * runTextPrompt + extractJson, for callers that expect a single JSON object back.
 * Reports a 'parse' failure when the model's text has no extractable object.
 */
export async function runJsonPrompt<T extends Record<string, unknown> = Record<string, unknown>>(
  args: PromptArgs,
): Promise<RunResult<T>> {
  const res = await runTextPrompt(args);
  if (!res.ok) return res;
  const parsed = extractJson(res.data);
  if (!parsed) return { ok: false, reason: "parse" };
  return { ok: true, data: parsed as T };
}
