"use client";

import { ChevronRight, Bot } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { approveTaskProposal, dismissTaskProposal } from "@/app/(app)/crm/tasks/actions";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { useProposalAction } from "@/components/round/use-proposal-action";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

/**
 * A pending `tasks.*` proposal from the propose→approve→apply→log loop, shaped
 * server-side for the board. Distinct from a SuggestedLane item (app-inferred):
 * these are genuine agent moves awaiting the founder's approval, so they sit
 * first and carry the shared Bot provenance.
 */
export type TaskProposal = {
  id: number;
  kind: string; // tasks.add | tasks.update | tasks.done | tasks.cancel
  summary: string;
  investorName: string | null;
  impactLabel: string | null; // "$2M · Term sheet"
  /** The task this proposal targets, so the detail sheet can surface it in
   *  place. Null for `tasks.add` (no row exists yet). */
  taskId: number | null;
  /** A one-glance old→new line for the targeted task, e.g. "due Jun 18 → Jun
   *  20" or "open → done". Null when there's nothing legible to diff. */
  diff: string | null;
};

/**
 * The agent's pending task moves, surfaced ABOVE the app-inferred SuggestedLane
 * so genuine propose→approve work reads first. Each row reuses
 * AgentProposalBanner + useProposalAction, so it looks and behaves identically
 * to every other round surface; Approve applies the proposal and the row folds
 * into the open lanes on refresh.
 */
export function ProposedLane({
  proposals,
  onApplied,
}: {
  proposals: TaskProposal[];
  onApplied: () => void;
}) {
  if (proposals.length === 0) return null;

  return (
    <Collapsible defaultOpen className="group/section rounded-lg border bg-card">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/section:rotate-90" />
        <Bot className="size-3.5 text-primary" />
        <span className="text-xs font-medium text-muted-foreground">Proposed by your agent</span>
        <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
          {proposals.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-1.5 border-t p-2">
          <AnimatePresence initial={false}>
            {proposals.map((p) => (
              <ProposedRow key={p.id} proposal={p} onApplied={onApplied} />
            ))}
          </AnimatePresence>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** One proposed move — its own pending/error state so a slow apply only dims its row. */
function ProposedRow({
  proposal,
  onApplied,
}: {
  proposal: TaskProposal;
  onApplied: () => void;
}) {
  const { pending, error, run } = useProposalAction();

  // Append the investor + raise stake so the banner answers "what does approving
  // this move?" at a glance — e.g. "Draft follow-up to Sequoia · $2M · Term sheet".
  const suffix = [proposal.investorName, proposal.impactLabel].filter(Boolean).join(" · ");
  const summary = suffix ? `${proposal.summary} · ${suffix}` : proposal.summary;

  return (
    <div className="flex flex-col gap-1">
      <AgentProposalBanner
        summary={summary}
        pending={pending}
        onApprove={() => run(() => approveTaskProposal(proposal.id).then((r) => {
          if (r.ok) onApplied();
          return r;
        }))}
        onReject={() => run(() => dismissTaskProposal(proposal.id).then((r) => {
          if (r.ok) onApplied();
          return r;
        }))}
      />
      {error && (
        <p className="px-1 text-[11px] text-rose-600 dark:text-rose-400">
          Couldn&apos;t apply — {error}
        </p>
      )}
    </div>
  );
}
