import type { KindActivity } from "@/lib/agent/activity";
import { cn } from "@/lib/utils";

/** A skill's rolled-up activity across the kinds it proposes. */
export type SkillActivity = {
  proposed: number;
  applied: number;
  rejected: number;
  pending: number;
  lastProposedAt: string | null;
};

/** Sum a set of per-kind buckets into one skill-level activity figure. */
export function aggregateActivity(buckets: KindActivity[]): SkillActivity {
  const acc: SkillActivity = {
    proposed: 0,
    applied: 0,
    rejected: 0,
    pending: 0,
    lastProposedAt: null,
  };
  for (const b of buckets) {
    acc.proposed += b.proposed;
    acc.applied += b.applied;
    acc.rejected += b.rejected;
    acc.pending += b.pending;
    if (b.lastProposedAt && (!acc.lastProposedAt || b.lastProposedAt > acc.lastProposedAt)) {
      acc.lastProposedAt = b.lastProposedAt;
    }
  }
  return acc;
}

/** "ran 3d ago" / "ran today" / null when never. Coarse, calm wording. */
function ranLabel(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const days = Math.floor((Date.now() - then) / 86_400_000);
  if (days <= 0) return "ran today";
  if (days === 1) return "ran yesterday";
  if (days < 7) return `ran ${days}d ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return `ran ${weeks}w ago`;
  return `ran ${Math.round(days / 30)}mo ago`;
}

/**
 * The trust signal for a skill row: when it last ran and the applied/rejected/
 * pending tally of the proposals it generated — the audit log surfaced per skill.
 * Pure presentational leaf (no client), reused across rows. Renders "no proposals
 * yet" for a skill that's never emitted anything.
 */
export function SkillActivityLine({ activity }: { activity: SkillActivity }) {
  if (activity.proposed === 0) {
    return <p className="text-xs text-muted-foreground">no proposals yet</p>;
  }

  const ran = ranLabel(activity.lastProposedAt);

  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      {ran ? (
        <>
          <span>{ran}</span>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <span className="tabular-nums">
        {activity.proposed} {activity.proposed === 1 ? "proposal" : "proposals"}
      </span>
      {activity.applied > 0 ? (
        <>
          <span aria-hidden>·</span>
          <Chip className="text-primary">{activity.applied} applied</Chip>
        </>
      ) : null}
      {activity.rejected > 0 ? (
        <>
          <span aria-hidden>·</span>
          <Chip className="text-destructive">{activity.rejected} rejected</Chip>
        </>
      ) : null}
      {activity.pending > 0 ? (
        <>
          <span aria-hidden>·</span>
          <Chip className="text-foreground">{activity.pending} pending</Chip>
        </>
      ) : null}
    </p>
  );
}

function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("tabular-nums", className)}>{children}</span>;
}
