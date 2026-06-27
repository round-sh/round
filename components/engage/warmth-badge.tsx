import { cn } from "@/lib/utils";
import type { WarmthStage } from "@/lib/engage/warmth";

/**
 * The X relationship stage for an investor, shown beside the tier badge. cold
 * shows nothing (no relationship yet to surface); the badge escalates in color
 * as the relationship warms, peaking at the "in conversation" trigger.
 */
const META: Record<Exclude<WarmthStage, "cold">, { label: string; cls: string }> = {
  aware: { label: "aware", cls: "bg-muted text-muted-foreground" },
  warm: { label: "warm", cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  "in-conversation": {
    label: "in conversation",
    cls: "bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400",
  },
};

export function WarmthBadge({ stage, className }: { stage: WarmthStage | null; className?: string }) {
  if (!stage || stage === "cold") return null;
  const m = META[stage];
  return (
    <span className={cn("inline-flex items-center rounded px-1.5 py-px text-[10px] font-medium", m.cls, className)}>
      {m.label}
    </span>
  );
}
