"use client";

import { EnrichmentReviewDialog, type EnrichmentReview } from "./enrichment-review-dialog";

/**
 * The field-by-field review queue: renders the review dialog for the head of the
 * queue (keyed by proposal so the dialog resets per investor) and nothing when
 * the queue is empty. Approve/reject wiring lives in the enrichment runner.
 */
export function EnrichmentReviewQueue({
  current,
  index,
  total,
  busy,
  onApprove,
  onReject,
}: {
  current: EnrichmentReview | null;
  index: number;
  total: number;
  busy: boolean;
  onApprove: (acceptedFields: string[]) => void;
  onReject: () => void;
}) {
  if (!current) return null;
  return (
    <EnrichmentReviewDialog
      key={current.proposalId}
      review={current}
      index={index}
      total={total}
      busy={busy}
      onApprove={onApprove}
      onReject={onReject}
    />
  );
}
