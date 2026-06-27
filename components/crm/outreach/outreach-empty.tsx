"use client";

import { Mail, PartyPopper } from "lucide-react";

import { usdCompact } from "@/lib/format";

export type OutreachRaise = {
  roundName: string | null;
  gap: number; // dollars left to close (target − secured)
  inConversation: number; // investors in a live conversation
};

/**
 * Warm, raise-aware terminal state — modeled on the Tasks board's TerminalState.
 * When there's still a gap, it points back at the pipeline ("keep them warm")
 * rather than rendering a decorative blank: the empty state still frames around
 * raising faster.
 */
export function OutreachEmpty({ raise }: { raise: OutreachRaise }) {
  const hasGap = raise.gap > 0 && raise.roundName != null;
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/40 p-10 text-center">
      {hasGap ? (
        <Mail className="size-6 text-primary" />
      ) : (
        <PartyPopper className="size-6 text-primary" />
      )}
      <p className="text-sm font-medium text-foreground">Inbox to outreach is clear</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {hasGap ? (
          raise.inConversation > 0 ? (
            <>
              {raise.inConversation}{" "}
              {raise.inConversation === 1 ? "investor" : "investors"} in conversation toward your{" "}
              {usdCompact(raise.gap)} gap — keep them warm from the pipeline.
            </>
          ) : (
            <>
              {usdCompact(raise.gap)} left on your {raise.roundName}. Add investors in the pipeline
              and owed emails land here.
            </>
          )
        ) : (
          "No emails owed right now. Drafts the agent writes from the pipeline land here for review."
        )}
      </p>
    </div>
  );
}
