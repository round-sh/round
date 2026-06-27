/**
 * Public surface of the proposal engine. Callers (server actions, the CLI, the
 * approvals UI) import from `@/lib/agent/proposals` and get the same names they
 * always did — the engine is now a registry of per-kind handlers (./handlers/*)
 * behind this façade. See ./types for the ProposalHandler contract and the
 * payload-shape docs.
 */

// Lifecycle (queue) + apply dispatch.
export {
  createProposal,
  updateProposalPayload,
  applyProposal,
  rejectProposal,
  listPendingProposals,
} from "./queue";

// Row → human view + targeting helpers.
export { buildProposalView, payloadInvestorId, payloadTaskId, payloadRoundId } from "./view";

// Client-safe payload helpers (no db/fs) — re-exported so callers keep one import.
export {
  isIrreversibleKind,
  payloadFounderNetDelta,
  payloadRunwayDelta,
} from "../proposal-payloads";
export type { FounderNetDelta, RunwayDelta } from "../proposal-payloads";

// Payload + view types.
export type {
  ProposalView,
  ProposalProvenance,
  ProposalChange,
  FilesPatchPayload,
  SpendAddPayload,
  SpendUpdatePayload,
  SpendRemovePayload,
  ReturnsAssumptionsPatch,
  ReturnsAssumptionsPayload,
  GrowthAssumptionsPayload,
  ApplyOverrides,
} from "./types";
