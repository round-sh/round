import Anthropic from "@anthropic-ai/sdk";

/**
 * Lazy Anthropic client, mirroring lib/exa/client.ts: constructed once from
 * ANTHROPIC_API_KEY with a helpful error when the key is missing. Server-only —
 * the key never reaches the client; UI surfaces gate on hasAnthropicKey().
 */

let cached: Anthropic | null = null;

export function hasAnthropicKey(): boolean {
  return !!process.env.ANTHROPIC_API_KEY?.trim();
}

export function getAnthropic(): Anthropic {
  if (cached) return cached;
  if (!hasAnthropicKey()) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Add it to .env.local — get a key at https://platform.claude.com.",
    );
  }
  cached = new Anthropic(); // reads ANTHROPIC_API_KEY from env
  return cached;
}

/** Cross-document synthesis (pitch docs + investor + signals) → Sonnet. */
export const TALKING_POINTS_MODEL = "claude-sonnet-4-6";

/**
 * Outreach email drafting → Opus. Voice quality is the whole point here — the
 * email goes out under the founder's name — so this one synthesis task runs on
 * the most capable model rather than the Sonnet default the other AI features use.
 */
export const OUTREACH_MODEL = "claude-opus-4-8";
