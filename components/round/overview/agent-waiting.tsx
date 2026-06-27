"use client";

import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Bot } from "lucide-react";

import {
  approveOverviewProposal,
  discardOverviewProposal,
} from "@/app/(app)/overview/actions";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { useProposalAction } from "@/components/round/use-proposal-action";
import type { ProposalView } from "@/lib/agent/proposals";

/** The minimal slice of a ProposalView this band renders, kept serializable. */
export type AgentWaitingRow = Pick<ProposalView, "id" | "summary" | "impact">;

/**
 * The "Agent is waiting on you" band — the propose→approve→apply loop, visible
 * on the agent-native home. Up to 3 pending proposals render as the shared
 * AgentProposalBanner wired through useProposalAction; the empty state mirrors
 * the approvals-queue copy and links to the full queue.
 *
 * Reuses the existing proposal primitives end-to-end — no new approval logic.
 */
export function AgentWaiting({
  proposals,
  pendingCount,
}: {
  /** Up to 3 pending proposals (already capped + view-built server-side). */
  proposals: AgentWaitingRow[];
  /** Total pending count, so "Review all →" appears when more than shown. */
  pendingCount: number;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="flex items-center gap-2 font-heading text-[15px] font-normal text-foreground">
          Agent is waiting on you
          {pendingCount > 0 ? (
            <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
              {pendingCount}
            </span>
          ) : null}
        </h2>
        {pendingCount > proposals.length ? (
          <Link
            href="/agent/approvals"
            className="text-xs text-primary underline-offset-2 hover:underline"
          >
            Review all →
          </Link>
        ) : null}
      </div>

      {proposals.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/40 p-8 text-center">
          <Bot className="size-4 text-muted-foreground" aria-hidden />
          <p className="max-w-sm text-sm text-muted-foreground">
            Nothing waiting on you. When your agent proposes a change, it lands here for a quick
            yes or no.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <AnimatePresence initial={false}>
            {proposals.map((p) => (
              <WaitingRow key={p.id} proposal={p} />
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

/** One pending proposal — its own pending/error state so a slow apply only dims its row. */
function WaitingRow({ proposal }: { proposal: AgentWaitingRow }) {
  const { pending, error, run } = useProposalAction();

  // Fold the deterministic impact the agent computed into the summary so the
  // banner answers "what does approving this do?" at a glance.
  const summary = proposal.impact ? `${proposal.summary} · ${proposal.impact}` : proposal.summary;

  return (
    <div className="flex flex-col gap-1">
      <AgentProposalBanner
        summary={summary}
        pending={pending}
        onApprove={() => run(() => approveOverviewProposal(proposal.id))}
        onReject={() => run(() => discardOverviewProposal(proposal.id))}
      />
      {error ? (
        <p className="px-1 text-[11px] text-rose-600 dark:text-rose-400">
          Couldn&apos;t apply — {error}
        </p>
      ) : null}
    </div>
  );
}
