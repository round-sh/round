import { DoorOpen, Hand, Heart } from "lucide-react";
import Link from "next/link";
import type * as React from "react";

import type { EngageCoverage, EngageWarmth } from "./types";

/**
 * The briefing header — sets the finite-scope contract (a count, not a feed) and
 * shows the warmth strip: touches banked today, doors open, people who noticed
 * you. The stats are relationship progress, never vanity follower counts.
 */
export function BriefingHeader({
  dateLabel,
  summary,
  warmth,
  coverage,
  lastSyncedLabel,
  action,
}: {
  dateLabel: string;
  summary: string;
  warmth: EngageWarmth;
  coverage: EngageCoverage;
  lastSyncedLabel: string | null;
  action?: React.ReactNode;
}) {
  const stats = [
    { icon: Heart, value: warmth.noticedYou, label: "noticed you" },
    { icon: DoorOpen, value: warmth.openDoors, label: warmth.openDoors === 1 ? "door open" : "doors open" },
    { icon: Hand, value: warmth.touchesToday, label: "touches today" },
  ];
  return (
    <header className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{dateLabel}</p>
          <h1 className="font-heading text-2xl font-normal text-foreground">Today&rsquo;s briefing</h1>
        </div>
        {action ? <div className="mt-0.5 shrink-0">{action}</div> : null}
      </div>
      <p className="text-sm text-muted-foreground">{summary}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2">
        {stats.map((s) => (
          <span key={s.label} className="flex items-center gap-1.5 text-sm">
            <s.icon className="size-4 text-primary" />
            <span className="font-medium tabular-nums text-foreground">{s.value}</span>
            <span className="text-muted-foreground">{s.label}</span>
          </span>
        ))}
      </div>
      {(lastSyncedLabel || coverage.untracked > 0) && (
        <p className="text-xs text-muted-foreground">
          {lastSyncedLabel && (
            <>
              List updated <span className="text-foreground">{lastSyncedLabel}</span>.{" "}
            </>
          )}
          {coverage.untracked > 0 && (
            <>
              Covers{" "}
              <span className="tabular-nums text-foreground">
                {coverage.tracked}/{coverage.total}
              </span>{" "}
              investors.{" "}
              <Link href="/crm/investors" className="text-foreground underline underline-offset-2 hover:text-primary">
                {coverage.untracked} missing an X handle
              </Link>
              {coverage.priorityGaps.length > 0 && ` — incl. ${coverage.priorityGaps.slice(0, 3).join(", ")}`}
            </>
          )}
        </p>
      )}
    </header>
  );
}
