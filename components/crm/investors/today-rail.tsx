"use client";

import { useMemo } from "react";
import { Bot, Clock, CircleDashed, Flame } from "lucide-react";

import { cn } from "@/lib/utils";

import type { SignalFacet } from "./investors-toolbar";
import type { InvestorRow } from "./investors-table";
import { investorSignalState } from "@/lib/crm/signals";

/**
 * The always-on "Today" rail: deterministic triage counts over the visible
 * rows, each a one-click filter. Renders nothing when there's no work — silence
 * is the signal, so it never decays into chrome. The four facets mirror the
 * `signal` filter the table reads, so tapping a chip just narrows the list.
 */
export function TodayRail({
  rows,
  now,
  active,
  onPick,
}: {
  rows: InvestorRow[];
  now: Date;
  active: SignalFacet;
  /** Toggle the facet (tapping the active chip clears it back to "all"). */
  onPick: (facet: SignalFacet) => void;
}) {
  // Recount only when the rows (or the day boundary) change — the parent
  // re-renders on every search keystroke, hover, and sheet toggle.
  const { stale, due, needsNext, pending } = useMemo(() => {
    let stale = 0;
    let due = 0;
    let needsNext = 0;
    let pending = 0;
    for (const r of rows) {
      const s = investorSignalState(r, now);
      if (s.ageDot === "stale") stale += 1;
      if (s.dueState !== "none") due += 1;
      if (s.needsNextAction) needsNext += 1;
      if (r.hasPendingProposal) pending += 1;
    }
    return { stale, due, needsNext, pending };
  }, [rows, now]);

  if (stale === 0 && due === 0 && needsNext === 0 && pending === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-heading text-[15px] font-normal text-foreground">Today</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {stale > 0 && (
          <RailChip
            active={active === "stale"}
            onClick={() => onPick("stale")}
            icon={<Flame className="size-3" />}
            tone="rose"
          >
            {stale} quiet ≥10d
          </RailChip>
        )}
        {due > 0 && (
          <RailChip
            active={active === "due"}
            onClick={() => onPick("due")}
            icon={<Clock className="size-3" />}
            tone="amber"
          >
            {due} due
          </RailChip>
        )}
        {needsNext > 0 && (
          <RailChip
            active={active === "needsNext"}
            onClick={() => onPick("needsNext")}
            icon={<CircleDashed className="size-3" />}
            tone="muted"
          >
            {needsNext} need a next action
          </RailChip>
        )}
        {pending > 0 && (
          <RailChip
            active={active === "pending"}
            onClick={() => onPick("pending")}
            icon={<Bot className="size-3" />}
            tone="primary"
          >
            {pending} to review
          </RailChip>
        )}
      </div>
    </div>
  );
}

const TONE: Record<string, string> = {
  rose: "border-rose-500/40 text-rose-700 dark:text-rose-300",
  amber: "border-amber-500/40 text-amber-700 dark:text-amber-300",
  primary: "border-primary/40 text-primary",
  muted: "border-border text-muted-foreground",
};

function RailChip({
  active,
  onClick,
  icon,
  tone,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  tone: keyof typeof TONE | string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
        active
          ? "border-primary bg-primary/10 text-primary"
          : cn(TONE[tone] ?? TONE.muted, "hover:bg-muted/60"),
      )}
    >
      {icon}
      <span className="tabular-nums">{children}</span>
    </button>
  );
}
