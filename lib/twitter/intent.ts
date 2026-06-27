import type { PostIntent } from "./rank";

/**
 * Heuristic post-intent classifier. Deterministic and free — runs without an
 * Anthropic key (degrades gracefully when none is set). A future pass can swap in a
 * batched LLM call for nuance, but the cheap rules already catch the two cases
 * that matter most: an "open door" (a fundraise-relevant signal) and a question
 * (the best reply opportunity).
 *
 * Order matters — the strongest fundraise signal wins. open-door > question >
 * hot-take > build-in-public > announcement > null.
 */

const OPEN_DOOR =
  /\b(raising|new fund|launching (?:a |our )?fund|first close|we'?re investing|now investing|first check|wrote (?:our|my) first check|backing founders|deploying capital|pitch me|what are you (?:building|working on)|looking to invest|open for pitches|seeking founders|portfolio companies?)\b/i;
const QUESTION = /\?\s*$|\b(thoughts\?|what do you think|how do you|anyone else|am i wrong)\b/i;
const HOT_TAKE = /\b(unpopular opinion|hot take|controversial|i disagree|everyone'?s wrong|nobody talks about)\b/i;
const BUILD_IN_PUBLIC =
  /\b(we just shipped|just shipped|we launched|just launched|we hit|crossed \$?\d|mrr|arr|churn|building in public|day \d+ of)\b/i;
const ANNOUNCEMENT = /\b(excited to announce|thrilled to|proud to|introducing|we'?re launching|today we)\b/i;

export function classifyIntent(text: string): PostIntent {
  const t = text ?? "";
  if (OPEN_DOOR.test(t)) return "open-door";
  if (QUESTION.test(t)) return "question";
  if (HOT_TAKE.test(t)) return "hot-take";
  if (BUILD_IN_PUBLIC.test(t)) return "build-in-public";
  if (ANNOUNCEMENT.test(t)) return "announcement";
  return null;
}
