"use client";

import { AnimatePresence } from "motion/react";
import { ChevronRight } from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/** A collapsible task lane: a labelled header with a count and an optional
 *  "scent" stake cue, plus an optional header action (e.g. snooze all). */
export function Lane({
  label,
  count,
  defaultOpen,
  muted,
  scent,
  headerAction,
  children,
}: {
  label: string;
  count: number;
  defaultOpen: boolean;
  muted?: boolean;
  scent?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="group/section rounded-lg border bg-card">
      <div className="flex w-full items-center gap-2 px-3 py-2">
        <CollapsibleTrigger className="flex flex-1 items-center gap-2 text-left">
          <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/section:rotate-90" />
          <span
            className={cn(
              "text-xs font-medium",
              muted ? "text-muted-foreground/70" : "text-muted-foreground",
            )}
          >
            {label}
          </span>
          <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
            {count}
          </span>
          {scent && (
            <span className="ml-auto truncate pl-2 text-[11px] tabular-nums text-muted-foreground">
              {scent}
            </span>
          )}
        </CollapsibleTrigger>
        {headerAction && <span className="shrink-0">{headerAction}</span>}
      </div>
      <CollapsibleContent>
        <div className="divide-y border-t">
          <AnimatePresence initial={false}>{children}</AnimatePresence>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
