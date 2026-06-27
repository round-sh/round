"use client";

import { AlertCircle, ChevronDown } from "lucide-react";

import type { OutreachContextManifest } from "@/lib/crm/outreach-context";
import { cn } from "@/lib/utils";

import { buildContextChips } from "./outreach-shared";

/** Collapsible "what the agent used" panel: input counts, freshness, gaps. */
export function ContextPanel({
  ctx,
  open,
  onToggle,
  onOpenInvestor,
}: {
  ctx: OutreachContextManifest;
  open: boolean;
  onToggle: () => void;
  onOpenInvestor: () => void;
}) {
  const chips = buildContextChips(ctx);

  return (
    <div className="border-t pt-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={cn("size-3 transition-transform", !open && "-rotate-90")} />
        What the agent used
        {ctx.gaps.length > 0 && (
          <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-1.5 text-[10px] text-amber-600 dark:text-amber-400">
            <AlertCircle className="size-2.5" />
            {ctx.gaps.length} gap{ctx.gaps.length === 1 ? "" : "s"}
          </span>
        )}
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <span
                key={c.label}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px]",
                  c.tone === "stale"
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {c.label}
                {c.tone === "stale" && " · stale"}
              </span>
            ))}
          </div>
          {ctx.gaps.length > 0 && (
            <ul className="flex flex-col gap-1">
              {ctx.gaps.map((g) => (
                <li key={g} className="flex items-start gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                  <AlertCircle className="mt-0.5 size-3 shrink-0" />
                  <span>{g}</span>
                </li>
              ))}
            </ul>
          )}
          {(ctx.signals.stale || ctx.signals.count === 0) && (
            <button
              type="button"
              onClick={onOpenInvestor}
              className="self-start text-[11px] text-primary hover:underline"
            >
              Open investor to refresh signals →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
