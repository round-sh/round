import type { TaskBucket } from "@/lib/crm/dates";

// Four legible urgency tiers from one hue ladder: filled rose → filled amber →
// bare amber text → muted. The due chip is the board's sole color accent.
export const PILL_TONE: Record<TaskBucket, string> = {
  overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  today: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  week: "text-amber-700/80 dark:text-amber-300/80",
  later: "bg-muted text-muted-foreground",
  none: "bg-muted text-muted-foreground",
};
