import { cn } from "@/lib/utils";

import type { WhyChip } from "./types";

/**
 * The "why this surfaced" chips on a feed card — each tone maps to a semantic
 * color so the explanation is scannable (a door is green, heat is amber, a CRM
 * relationship is rose). Computed at rank time; rendered verbatim here.
 */

const TONE_CLASS: Record<WhyChip["tone"], string> = {
  reciprocity: "bg-primary/10 text-primary ring-1 ring-primary/20",
  door: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  fresh: "bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/20 dark:text-sky-400",
  heat: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  investor: "bg-primary/10 text-primary",
  relationship: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  neutral: "bg-muted text-muted-foreground",
};

export function WhyChips({ chips, className }: { chips: WhyChip[]; className?: string }) {
  if (chips.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {chips.map((chip, i) => (
        <span
          key={`${chip.label}-${i}`}
          className={cn(
            "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-none",
            TONE_CLASS[chip.tone],
          )}
        >
          {chip.label}
        </span>
      ))}
    </div>
  );
}
