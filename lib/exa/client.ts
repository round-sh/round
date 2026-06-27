import Exa, {
  type CreateWebsetParameters,
  type EnrichmentResult,
  type Webset,
  type WebsetItem,
  type WebsetItemCompanyProperties,
  type WebsetItemPersonProperties,
} from "exa-js";

/**
 * Tiny wrapper around the official `exa-js` SDK so scripts in this repo can
 * stay terse and shape-aware. The MCP servers in `.cursor/mcp.json` are the
 * primary surface for coding agents; this is for our own enrichment scripts.
 */

let cached: Exa | null = null;

/**
 * Lazily construct an `Exa` client from `process.env.EXA_API_KEY`. Throws a
 * helpful error if the key is missing — `tsx --env-file=.env.local` (or a
 * shell `export`) is the supported way to provide it.
 */
export function getExa(): Exa {
  if (cached) return cached;
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) {
    throw new Error(
      "EXA_API_KEY is not set. Either run with `tsx --env-file=.env.local` " +
        "(see scripts in package.json) or `export EXA_API_KEY=...` in your shell. " +
        "Get a key at https://dashboard.exa.ai/api-keys.",
    );
  }
  cached = new Exa(apiKey);
  return cached;
}

/** Create a webset and immediately return — caller decides when to wait. */
export function createWebset(params: CreateWebsetParameters): Promise<Webset> {
  return getExa().websets.create(params);
}

/**
 * Wait for a webset to reach `status: "idle"`. Wraps the SDK's built-in
 * polling and surfaces a sane default timeout for our long-ish enrichments.
 */
export function waitUntilIdle(
  id: string,
  opts: { timeoutMs?: number; pollIntervalMs?: number; onPoll?: (s: string) => void } = {},
): Promise<Webset> {
  const { timeoutMs = 5 * 60_000, pollIntervalMs = 5_000, onPoll } = opts;
  return getExa().websets.waitUntilIdle(id, {
    timeout: timeoutMs,
    pollInterval: pollIntervalMs,
    onPoll: onPoll ? (status) => onPoll(String(status)) : undefined,
  });
}

/** Pull every item from a webset, paginating internally. */
export function listAllItems(websetId: string): Promise<WebsetItem[]> {
  return getExa().websets.items.getAll(websetId);
}

/**
 * Convenience: project the enrichment results onto a {description -> value}
 * map keyed by the `description` text the caller provided when creating the
 * webset. Useful when scripts mirror enrichments to typed CRM columns.
 */
export function enrichmentMap(
  item: WebsetItem,
  enrichmentDescriptionsById: Record<string, string>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const r of item.enrichments ?? []) {
    const desc = enrichmentDescriptionsById[r.enrichmentId];
    if (!desc) continue;
    out[desc] = firstResult(r);
  }
  return out;
}

function firstResult(r: EnrichmentResult): string | null {
  if (!r.result || r.result.length === 0) return null;
  return r.result[0] ?? null;
}

export type {
  CreateWebsetParameters,
  Webset,
  WebsetItem,
  WebsetItemCompanyProperties,
  WebsetItemPersonProperties,
};
