"use client";

import { CalendarClock, Check, Sparkles } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { PILL_TONE } from "./pill-tone";
import { SnoozePopover } from "./snooze-popover";
import type { TaskTicket } from "./types";

/** The single highest-leverage move, spotlit so the founder can act first. */
export function HeroCard({
  task,
  onDone,
  onReschedule,
  onOpen,
  onOpenInvestor,
}: {
  task: TaskTicket;
  onDone: () => void;
  onReschedule: (dueAt: string | null) => void;
  onOpen: () => void;
  onOpenInvestor: (id: number) => void;
}) {
  // Why this earned #1 — stated honestly from the same pinned → impact → due
  // sort keys, so the ranking is trustworthy at a glance. Defers timing to the
  // due pill; the eyebrow carries leverage.
  const why = task.pinned
    ? "You pinned this"
    : task.bucket === "overdue"
      ? task.impactLabel
        ? `Top move · ${task.impactLabel}`
        : "Overdue — clear it first"
      : task.impactLabel
        ? "Highest-impact open task"
        : "Next up by due date";
  return (
    <div className="rounded-xl border border-primary/40 bg-gradient-to-br from-primary/[0.10] to-transparent p-4 shadow-sm ring-1 ring-primary/10">
      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-primary">
        <Sparkles className="size-3.5" /> Right now
        <span className="text-muted-foreground">· {why}</span>
      </p>
      <button
        type="button"
        onClick={onOpen}
        className="block text-left text-[15px] font-medium leading-snug text-foreground hover:underline"
      >
        {task.text}
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {task.investorName && (
          <button
            type="button"
            onClick={() => task.investorId != null && onOpenInvestor(task.investorId)}
            className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 hover:bg-muted/70"
          >
            <InvestorAvatarClient
              name={task.investorName}
              logoSrc={task.logoSrc}
              className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
            />
            {task.investorName}
          </button>
        )}
        {task.impactLabel && <span className="tabular-nums">{task.impactLabel}</span>}
        {task.dueLabel && (
          <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums", PILL_TONE[task.bucket])}>
            {task.dueLabel}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" className="h-8 gap-1.5" onClick={onDone}>
          <Check className="size-3.5" /> Mark done
        </Button>
        <SnoozePopover dueAt={task.dueAt} onPick={onReschedule} align="start">
          <Button size="sm" variant="outline" className="h-8 gap-1.5">
            <CalendarClock className="size-3.5" /> Snooze
          </Button>
        </SnoozePopover>
      </div>
    </div>
  );
}
