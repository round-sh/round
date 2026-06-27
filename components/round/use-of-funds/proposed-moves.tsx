"use client";

import { AnimatePresence, motion } from "motion/react";

import { SectionCard } from "@/components/round/section-card";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { Button } from "@/components/ui/button";
import { Bot, Check, X } from "lucide-react";
import { transition } from "@/lib/motion";

/** A pending `spend.*` move, flattened to what the card needs to render. */
export interface SpendProposal {
  id: number;
  kind: string; // spend.add | spend.update | spend.remove
  summary: string;
  /** The spend line this move affects, if known (label). */
  line: string | null;
  /** Deterministic runway impact in months, if the agent computed one. */
  runway: { before: number; after: number } | null;
}

/**
 * "Proposed by your agent" — surfaces pending spend.* moves on the use-of-funds
 * page as approve→apply diffs with their runway impact, so the page reads as
 * agent-native rather than a static spreadsheet. Renders nothing when there's
 * nothing pending, so non-agent users see no change.
 *
 * Reuses the shared apply/reject server actions (passed in by the page shell);
 * each row mirrors the AgentProposalBanner visual language (dashed primary
 * border, Bot icon, Approve / Dismiss) so agent moves read the same everywhere.
 */
export function ProposedMoves({
  proposals,
  onApprove,
  onDismiss,
}: {
  proposals: SpendProposal[];
  onApprove: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: (id: number) => Promise<{ ok: boolean; error?: string }>;
}) {
  // Empty state stays silent — the page is unchanged when nothing's pending.
  if (proposals.length === 0) return null;

  return (
    <SectionCard
      title="Proposed by your agent"
      description="Review before it touches the model."
      defaultOpen
      contentClassName="p-0"
    >
      <ul className="divide-y">
        <AnimatePresence initial={false}>
          {proposals.map((p, i) => (
            <motion.li
              key={p.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ ...transition.enter, delay: i * 0.03 }}
            >
              <MoveRow proposal={p} onApprove={onApprove} onDismiss={onDismiss} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </SectionCard>
  );
}

function MoveRow({
  proposal,
  onApprove,
  onDismiss,
}: {
  proposal: SpendProposal;
  onApprove: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: (id: number) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { pending, error, run } = useProposalAction();

  const widens = proposal.runway != null && proposal.runway.after >= proposal.runway.before;

  return (
    <div className="flex flex-col gap-2 px-5 py-3.5">
      <div className="flex items-start gap-2.5">
        <Bot className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground">{proposal.summary}</p>
          {proposal.line ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{proposal.line}</p>
          ) : null}
        </div>
        {proposal.runway ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              widens
                ? "bg-primary/10 text-primary"
                : "bg-destructive/10 text-destructive"
            }`}
          >
            runway {Math.round(proposal.runway.before)} → {Math.round(proposal.runway.after)} mo
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5 pl-[26px]">
        <Button
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          disabled={pending}
          onClick={() => run(() => onApprove(proposal.id))}
        >
          <Check className="size-3" /> Approve
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 gap-1 px-2 text-xs"
          disabled={pending}
          onClick={() => run(() => onDismiss(proposal.id))}
        >
          <X className="size-3" /> Dismiss
        </Button>
        {error ? <span className="text-xs text-destructive">{error}</span> : null}
      </div>
    </div>
  );
}
