/**
 * Client-safe pure helpers for reading proposal payloads — deliberately FREE of
 * any `@/db` / `node:fs` import so client components (the approvals queue, the
 * proposal card) can read deterministic deltas and reversibility WITHOUT pulling
 * the server-only SQLite module into the browser bundle. The server-side
 * `lib/agent/proposals.ts` re-exports everything here, so callers can keep
 * importing from that one module.
 */

/** Deterministic runway impact of a `spend.*` move, in months. */
export type RunwayDelta = { before: number; after: number };

/** Deterministic founder net-cash impact of a `returns.assumptions` move ($). */
export type FounderNetDelta = { founderNetBefore: number; founderNetAfter: number };

/** The runway before→after a `spend.*` proposal claims it will produce, if any. */
export function payloadRunwayDelta(
  kind: string,
  payload: Record<string, unknown>,
): RunwayDelta | null {
  if (!kind.startsWith("spend.")) return null;
  const r = payload.runway as RunwayDelta | undefined;
  return r && typeof r.before === "number" && typeof r.after === "number" ? r : null;
}

/** The founder net-cash before→after a `returns.assumptions` move claims, if any. */
export function payloadFounderNetDelta(
  kind: string,
  payload: Record<string, unknown>,
): FounderNetDelta | null {
  if (kind !== "returns.assumptions") return null;
  const i = payload.impact as FounderNetDelta | undefined;
  return i &&
    typeof i.founderNetBefore === "number" &&
    typeof i.founderNetAfter === "number"
    ? i
    : null;
}

/** Irreversible by policy: round/spend/returns/growth moves rewrite the model document. */
const IRREVERSIBLE_PREFIXES = ["round.", "spend.", "returns.", "growth."];

/** True when a proposal kind mutates the scenario model (gated behind confirm). */
export function isIrreversibleKind(kind: string): boolean {
  return IRREVERSIBLE_PREFIXES.some((p) => kind.startsWith(p));
}
