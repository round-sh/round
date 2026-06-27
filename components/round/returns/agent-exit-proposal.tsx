"use client";

import { AnimatePresence, motion } from "motion/react";
import { Bot, Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { transition } from "@/lib/motion";
import { usd } from "@/lib/format";

/** A pending `returns.assumptions` move, flattened to what the strip renders. */
export interface ExitProposal {
  id: number;
  summary: string;
  /** Founder net cash before→after the move, if the agent computed it. */
  impact: { founderNetBefore: number; founderNetAfter: number } | null;
}

/**
 * A quiet, dismissible strip surfacing an agent-proposed exit-assumption set —
 * an exit valuation from comps the agent found, a defensible cap-gains rate, and
 * QSBS eligibility — with the deterministic impact on Founder net cash and an
 * Apply / Dismiss pair. Reads the same proposal source the rest of the round
 * pages do (listPendingProposals → server snapshot); renders nothing when
 * nothing is pending, so the static page is unchanged with no agent at work.
 */
export function AgentExitProposal({
  proposal,
  onApprove,
  onDismiss,
}: {
  proposal: ExitProposal | null;
  onApprove: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: (id: number) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { pending, error, run } = useProposalAction();

  // Nothing pending → the strip is silent and the page reads as a plain editor.
  const hasProposal = proposal != null;

  const delta = proposal?.impact
    ? proposal.impact.founderNetAfter - proposal.impact.founderNetBefore
    : null;
  const deltaUp = delta != null && delta >= 0;

  return (
    <AnimatePresence initial={false}>
      {hasProposal ? (
        <motion.div
          key={proposal.id}
          layout
          initial={{ opacity: 0, y: -2 }}
          animate={{ opacity: pending ? 0.6 : 1, y: 0 }}
          exit={{ opacity: 0, y: -2 }}
          transition={transition.enter}
          className="flex flex-col gap-2 rounded-lg border bg-primary/5 px-4 py-3 sm:flex-row sm:items-center"
        >
          <Bot className="mt-0.5 size-4 shrink-0 text-primary sm:mt-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-foreground">{proposal.summary}</p>
            {delta != null ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                Applying this changes your net cash by{" "}
                <span
                  className={
                    deltaUp
                      ? "font-medium tabular-nums text-primary"
                      : "font-medium tabular-nums text-destructive"
                  }
                >
                  {deltaUp ? "+" : "−"}
                  {usd(Math.abs(delta))}
                </span>{" "}
                vs current.
              </p>
            ) : null}
            {error ? (
              <p className="mt-0.5 text-xs text-destructive">{error}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              disabled={pending}
              onClick={() => run(() => onApprove(proposal.id))}
            >
              <Check className="size-3" /> Apply
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2.5 text-xs"
              disabled={pending}
              onClick={() => run(() => onDismiss(proposal.id))}
            >
              <X className="size-3" /> Dismiss
            </Button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
