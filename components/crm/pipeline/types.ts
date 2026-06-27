/**
 * Serializable DTOs crossing the server → client boundary for the pipeline
 * board. Built in app/(app)/crm/pipeline/page.tsx; consumed by the client
 * board. Everything here must be plain JSON (no Dates, no node handles).
 */

export type PipelineCard = {
  id: number;
  name: string;
  rank: number | null;
  /** ISO-ish timestamp, used by the per-lane "recently active" sort. */
  updatedAt: string;
  tier: string | null;
  type: string | null;
  contact: string | null;
  fit: number | null;
  checkSize: string | null;
  status: string;
  nextAction: string | null;
  committedAmount: number | null;
  logoSrc: string | null;
  /** Engaged but quiet: no contact in more than `staleDays`. */
  isStale: boolean;
  /** nextActionDueAt is in the past. */
  isOverdue: boolean;
  /** Engaged but has no scheduled next action — its own attention signal. */
  noNextStep: boolean;
  /** Pending agent proposals touching this investor (excluding status-move ghosts). */
  pendingProposalCount: number;
  /**
   * When exactly one kind of non-status proposal is pending for this investor,
   * the dominant provenance ('meeting' | 'enrichment' | 'draft' | 'task') so the
   * Bot badge can read "Meeting synced — review" instead of a bare count. Null
   * when mixed or none.
   */
  pendingKindHint: PendingKindHint | null;
};

/** Provenance of a single pending non-status proposal, for the Bot badge label. */
export type PendingKindHint = "meeting" | "enrichment" | "draft" | "task";

/** A pending `investors.update` proposal that moves a card — rendered as a ghost. */
export type GhostProposal = {
  proposalId: number;
  investorId: number;
  investorName: string;
  summary: string;
  proposedStatus: string;
  createdAtLabel: string;
  /** The investor row changed after this was proposed — review before approving. */
  drift: boolean;
};

export type RoundSourceOption = { id: number; label: string };
