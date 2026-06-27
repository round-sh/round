"use client";

import * as React from "react";
import { ChevronDown, Trash2 } from "lucide-react";

import { number, usd } from "@/lib/format";
import type { RevenueActual } from "@/lib/round/types";
import { cn } from "@/lib/utils";

/** A compact, reviewable log of the months you've recorded — with delete. */
export function ActualsList({ actuals, onDelete }: { actuals: RevenueActual[]; onDelete: (month: string) => void }) {
  const [open, setOpen] = React.useState(false);
  if (actuals.length === 0) return null;

  return (
    <div className="rounded-lg border bg-card/40">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
        <span>{number(actuals.length)} month{actuals.length === 1 ? "" : "s"} logged</span>
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="border-t">
          {actuals.map((a, i) => {
            const prev = actuals[i - 1];
            const addedCustomers = prev ? a.customers - prev.customers : null;
            return (
              <div key={a.month} className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs">
                <span className="w-16 shrink-0 tabular-nums text-foreground">{a.month}</span>
                <span className="flex-1 tabular-nums text-muted-foreground">
                  {number(a.customers)} customers · {usd(Math.round(a.mrr))}/mo
                  {addedCustomers != null ? <span className="ml-2 text-muted-foreground/70">({addedCustomers >= 0 ? "+" : ""}{number(addedCustomers)})</span> : null}
                </span>
                <button type="button" onClick={() => onDelete(a.month)} aria-label={`Delete ${a.month}`} className="text-muted-foreground transition-colors hover:text-destructive">
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
