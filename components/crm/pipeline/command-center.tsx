import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { StatCard } from "@/components/round/stat-card";
import { usd } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The strip above the board: where the round stands, what needs the founder
 * today, and what the agent is waiting on. Round-fill math mirrors /overview
 * (the active scenario's live raise is the source of truth for committed
 * dollars — see lib/round/raise.ts).
 */
export function CommandCenter({
  committedTotal,
  targetTotal,
  roundName,
  engaged,
  total,
  attention,
  pendingProposals,
}: {
  committedTotal: number;
  targetTotal: number;
  roundName?: string | null;
  engaged: number;
  total: number;
  attention: number;
  pendingProposals: number;
}) {
  const fillPct = targetTotal > 0 ? Math.round((committedTotal / targetTotal) * 100) : 0;

  return (
    <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
      <StatCard
        accent
        label={
          <>
            Round fill
            {roundName ? <span className="font-normal"> · {roundName}</span> : null}
          </>
        }
        value={usd(committedTotal)}
        sub={
          <>
            <span className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary transition-[width] duration-500"
                style={{ width: `${Math.min(100, fillPct)}%` }}
              />
            </span>
            <span className="mt-1 block">
              {fillPct}% of {usd(targetTotal)} target
            </span>
          </>
        }
      />

      <StatCard label="In play" value={String(engaged)} sub={`of ${total} targets engaged`} />

      {/* Not just a number — clicking filters the board to the cards behind it. */}
      <Link href="/crm/pipeline?attention=1" className="group block rounded-lg">
        <StatCard
          label={
            <span className="flex items-center gap-1">
              Needs attention
              <ArrowUpRight className="size-3 opacity-0 transition-opacity group-hover:opacity-60" />
            </span>
          }
          value={
            <span className={cn(attention > 0 && "text-amber-600 dark:text-amber-400")}>
              {attention}
            </span>
          }
          sub={attention > 0 ? "overdue or gone quiet — click to triage" : "all caught up"}
          className="h-full transition-colors group-hover:border-foreground/30"
        />
      </Link>

      <Link href="/agent/approvals" className="group block rounded-lg">
        <StatCard
          label={
            <span className="flex items-center gap-1">
              Awaiting your approval
              <ArrowUpRight className="size-3 opacity-0 transition-opacity group-hover:opacity-60" />
            </span>
          }
          value={
            <span className={cn(pendingProposals > 0 && "text-primary")}>{pendingProposals}</span>
          }
          sub={pendingProposals === 1 ? "agent proposal" : "agent proposals"}
          className="h-full transition-colors group-hover:border-foreground/30"
        />
      </Link>
    </div>
  );
}
