import type { ZodType } from "zod";

import type { RevenueConfig, ScenarioInput, SpendItem } from "../../round/types";
import type { FounderNetDelta, RunwayDelta } from "../proposal-payloads";

/**
 * Shared types for the proposal engine. The engine is a registry of per-kind
 * {@link ProposalHandler}s: each kind owns its payload schema, its apply
 * mutation, and the small pieces of human-view metadata it contributes. Nothing
 * here touches the db or fs, so it is safe for client and server callers alike.
 */

/** Payload for the `files.patch` proposal kind. */
export type FilesPatchPayload = {
  path: string; // workspace-relative, e.g. "company/profile.md"
  baseContent: string; // disk content the agent saw at propose time
  proposedContent: string; // full new file content the agent wanted
  binary?: boolean;
};

/** Payload shapes for the `spend.*` proposal kinds. */
export type SpendAddPayload = { item: SpendItem; runway?: RunwayDelta };
export type SpendUpdatePayload = { id: number; patch: Partial<SpendItem>; runway?: RunwayDelta };
export type SpendRemovePayload = { id: number; runway?: RunwayDelta };

/** The scenario-global returns levers a `returns.assumptions` proposal may set. */
export type ReturnsAssumptionsPatch = Partial<
  Pick<ScenarioInput, "exitValuation" | "capGainsTaxPct" | "applyQsbs" | "qsbsCapPerHolder">
>;

/** Payload shape for the `returns.assumptions` proposal kind. */
export type ReturnsAssumptionsPayload = {
  patch: ReturnsAssumptionsPatch;
  impact?: FounderNetDelta;
};

/**
 * Payload for `growth.assumptions` — the agent's credibility critique of the
 * revenue model. `patch` is shallow-merged into the active scenario's revenue
 * config (e.g. soften a band, lower NRR to a defensible level); `rationale` is
 * the plain-English reasoning shown in the approval banner.
 */
export type GrowthAssumptionsPayload = {
  patch: Partial<RevenueConfig>;
  rationale?: string;
};

/**
 * Optional per-apply overrides: the founder's accepted-hunk set (`files.patch`)
 * or accepted-field subset (`investors.update` — e.g. enrichment review).
 */
export type ApplyOverrides = { acceptedHunkIndices?: number[]; acceptedFields?: string[] };

/** Where a proposal came from, surfaced as a provenance chip on the card. */
export type ProposalProvenance =
  | "granola"
  | "calcom"
  | "gcal"
  | "matcap"
  | "gmail"
  | "exa"
  | "claude"
  | null;

/** One before→after field row in a proposal's diff. */
export type ProposalChange = { field: string; before: string; after: string };

/** An existing investor a new-prospect `investors.add` may duplicate. */
export type DuplicateOf = { id: number; name: string; similarity: number };

/**
 * A fully serializable, human-readable view of one pending proposal — kind +
 * summary + provenance + drift + before→after field changes + an impact line.
 * The page maps each row through `buildProposalView` so the client renders a
 * typed view, never raw JSON. No Date / handles cross the boundary (strings only).
 */
export type ProposalView = {
  id: number;
  kind: string;
  kindLabel: string;
  summary: string;
  reversible: boolean;
  createdAt: string;
  createdAtLabel: string;
  provenance: ProposalProvenance;
  drift: boolean;
  duplicateOf?: DuplicateOf;
  changes: ProposalChange[];
  impact?: string;
  /** Carried verbatim for kind-specific diff renderers (files.patch, meetings, drafts). */
  payload: string;
};

/** Context passed to a handler's `apply` — the founder's per-apply overrides. */
export type ApplyContext = { overrides?: ApplyOverrides };

/**
 * One proposal kind, fully self-contained: its payload schema, its apply
 * mutation, and the optional view/targeting metadata it contributes. The
 * registry assembles these so adding a kind is one new handler — no central
 * switch, no edits to the queue or the view builder (Open/Closed).
 */
export type ProposalHandler<T = unknown> = {
  /** Dotted kind, e.g. "investors.add". */
  kind: string;
  /** Sentence-case label for the approvals card ("New investor"). */
  label: string;
  /** Validates + narrows the stored JSON payload before apply. */
  schema: ZodType<T>;
  /** Perform the real mutation; returns a short result note. */
  apply: (payload: T, ctx: ApplyContext) => string;

  // ── optional dedup hooks (collapse retries in the pending queue) ──
  /** Stable key; an identical pending proposal of the same kind collapses to it. */
  dedupeKey?: (payload: T) => string | null;
  /** Returns a sentinel id when the thing already exists live (skip proposing). */
  skipIfExists?: (payload: T) => number | null;

  // ── optional human-view contributions (no kind-switch in view.ts) ──
  provenance?: (payload: T) => ProposalProvenance;
  changes?: (payload: T) => ProposalChange[];
  impact?: (payload: T) => string | undefined;
  duplicateOf?: (payload: T) => DuplicateOf | undefined;
  /** updatedAt of the row this proposal touches, for drift detection. */
  touchedUpdatedAt?: (payload: T) => string | null;

  // ── optional targeting (route a pending proposal to its row's surface) ──
  investorId?: (payload: T) => number | null;
  taskId?: (payload: T) => number | null;
  roundId?: (payload: T) => number | null;
};
