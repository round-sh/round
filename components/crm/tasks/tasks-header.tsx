"use client";

import { motion } from "motion/react";
import { Keyboard, PartyPopper } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { riseVariants } from "@/lib/motion";
import { usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { GroupBy } from "./group-tasks";

export type RaiseSummary = {
  roundName: string | null;
  gap: number; // dollars left to close (target − secured)
  secured: number;
  securedCount: number;
  inDiligence: number; // investors in Diligence / Term sheet
};

/** Header: open/overdue counts, the raise stake, and the grouping toggle. */
export function Header({
  openCount,
  overdueCount,
  raise,
  raiseMovingCount,
  groupBy,
  onGroupBy,
  shortcutsOpen,
  onShortcutsOpenChange,
}: {
  openCount: number;
  overdueCount: number;
  raise: RaiseSummary;
  raiseMovingCount: number;
  groupBy: GroupBy;
  onGroupBy: (g: GroupBy) => void;
  shortcutsOpen: boolean;
  onShortcutsOpenChange: (o: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <h2 className="font-heading text-[15px] font-normal text-foreground">
          <span className="font-sans tabular-nums">{openCount}</span> open{" "}
          {openCount === 1 ? "task" : "tasks"}
        </h2>
        {overdueCount > 0 && (
          <span className="rounded-md bg-rose-500/10 px-1.5 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
            {overdueCount} overdue
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <ShortcutsPopover open={shortcutsOpen} onOpenChange={onShortcutsOpenChange} />
          <div className="flex items-center gap-1 rounded-lg border bg-card p-0.5">
          {(["due", "investor", "stage"] as GroupBy[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => onGroupBy(g)}
              className={cn(
                "rounded-md px-2 py-1 text-xs capitalize transition-colors",
                groupBy === g
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {g === "due" ? "Due" : g === "investor" ? "Investor" : "Stage"}
            </button>
          ))}
          </div>
        </div>
      </div>
      {raise.roundName != null && (
        <motion.p
          key={`${raise.gap}-${raiseMovingCount}`}
          variants={riseVariants}
          initial="hidden"
          animate="visible"
          className="text-xs"
        >
          {raise.gap > 0 ? (
            <>
              <span className="font-medium tabular-nums text-foreground">
                {usdCompact(raise.gap)}
              </span>
              <span className="text-muted-foreground">
                {" "}
                from closing your {raise.roundName} · {raiseMovingCount}{" "}
                {raiseMovingCount === 1 ? "task moves" : "tasks move"} it
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">
              Your {raise.roundName} is fully committed 🎉 — keep the momentum
            </span>
          )}
        </motion.p>
      )}
    </div>
  );
}

/** Quiet, discoverable keyboard legend — opened by the Header glyph or the "?" key. */
const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["c"], label: "Add a task" },
  { keys: ["j", "k"], label: "Move selection" },
  { keys: ["e"], label: "Edit title" },
  { keys: ["x"], label: "Complete" },
  { keys: ["p"], label: "Pin / unpin" },
  { keys: ["t"], label: "Snooze to tomorrow" },
  { keys: ["↵"], label: "Open details" },
  { keys: ["?"], label: "Toggle this menu" },
];

function ShortcutsPopover({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="rounded-md p-1 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <Keyboard className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-2">
        <p className="px-1 pb-1.5 text-[11px] font-medium text-muted-foreground">Keyboard</p>
        <div className="flex flex-col gap-0.5">
          {SHORTCUTS.map((s) => (
            <div key={s.label} className="flex items-center justify-between rounded px-1 py-0.5">
              <span className="text-xs text-foreground">{s.label}</span>
              <span className="flex items-center gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Warm, raise-aware empty state — momentum, not a blank slate. */
export function TerminalState({ raise }: { raise: RaiseSummary }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/40 p-10 text-center">
      <PartyPopper className="size-6 text-primary" />
      <p className="text-sm font-medium text-foreground">All clear — no open tasks.</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {raise.secured > 0
          ? `${usdCompact(raise.secured)} committed across ${raise.securedCount} ${raise.securedCount === 1 ? "check" : "checks"}${raise.inDiligence > 0 ? `, ${raise.inDiligence} in diligence` : ""}. Add a task above, or let follow-ups from the pipeline land here.`
          : "Add a task above, or follow-ups you and the agent capture from the pipeline land here, grouped by when they're due."}
      </p>
    </div>
  );
}
