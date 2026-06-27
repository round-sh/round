import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * The founder's voice & tone guide — a single markdown file the founder owns and
 * edits (in Settings → Voice & tone). It is injected verbatim into every X draft
 * prompt so replies and posts sound like THEM, not like an AI. Kept out of the
 * generic product-context read (which is facts) so voice instructions are weighted
 * as voice, not mixed with company data.
 */

export const VOICE_REL_PATH = "company/voice.md";

export const DEFAULT_VOICE = `# My voice & tone

How I sound on X. Edit this freely — every drafted reply and post is written to match it.

## Who I am
- A technical founder building in AI infra / agents / dev tools. I've shipped real things and can speak from experience.

## How I sound
- Plain, direct, specific. Like a smart, busy person typing fast — not a brand account.
- Concrete over clever. I lead with a real detail, a number, or a sharp question.
- Confident but not arrogant. Generous to others. Curious.
- Lowercase-leaning is fine. One emoji at most, and only if it's natural.

## What good looks like (examples in my voice)
- "we tried this for 3 weeks and it fell over at ~50 concurrent agents — the bottleneck was X, not Y. curious if you hit the same wall."
- "hot take: most 'agent frameworks' are just retry loops with vibes. the hard part is state, not orchestration."
- "shipped the eval harness today. found 4 silent regressions we'd have missed. building in public: here's what broke."

## Never
- "Great post!", "so true", "couldn't agree more", thanks-for-sharing filler.
- Buzzwords: leverage, synergy, game-changing, revolutionary, cutting-edge.
- Pitching investors in replies. Fawning. Exclamation-stacking. Hashtag soup.

## Topics I have a real point of view on
- agent evals, inference cost, LLM tooling, dev-tool DX, what actually breaks in production.
`;

export function voiceFilePath(): string | null {
  const root = workspaceRoot();
  return root ? join(root, VOICE_REL_PATH) : null;
}

/** The founder's voice guide, or "" when none is saved yet. */
export function readVoiceGuide(): string {
  const path = voiceFilePath();
  if (!path) return "";
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "";
  }
}

export function writeVoiceGuide(content: string): void {
  const path = voiceFilePath();
  if (!path) throw new Error("No workspace selected — open a workspace to save your voice guide.");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}
