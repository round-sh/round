import { usd, usdCompact } from "@/lib/format";

/** The stacked fill segments, pre-computed server-side (cumulative-capped). */
export type FillSegments = { paidPct: number; committedPct: number; plannedPct: number };

/**
 * The one confidence picture on /overview. A single line answers "is the raise
 * on track" in two seconds — round name + committed/target + % + an optional
 * "+$Xk this week" delta — and owns the stacked fill bar so the headline metric
 * and the bar can never drift (both read the same liveRaise numbers).
 *
 * Server component: pure presentation of values the page already computed from
 * `liveRaise`, so it stays inside the page's data read with no client cost.
 */
export function RaiseHeadline({
  roundName,
  committedTotal,
  targetTotal,
  fillPct,
  paid,
  secured,
  planned,
  segments,
  deltaThisWeek,
}: {
  roundName: string | null;
  committedTotal: number;
  targetTotal: number;
  fillPct: number;
  paid: number;
  secured: number;
  planned: number;
  segments: FillSegments;
  /**
   * Committed-capital change since the founder's last visit, in dollars. Only
   * rendered when an honest baseline exists — null omits the chip (never a
   * fabricated zero).
   */
  deltaThisWeek?: number | null;
}) {
  // Verdict: a filled round reads "On track"; otherwise the gap to target. The
  // displayed % is capped at 100 to match the cumulative-capped fill bar — the
  // committed/target dollars above already convey an over-subscribed round, so
  // the headline number and the bar can never disagree.
  const onTrack = fillPct >= 100;
  const displayPct = Math.min(100, Math.max(0, fillPct));
  const verdict = onTrack ? "On track" : `${displayPct}% to target`;
  const showDelta = deltaThisWeek != null && deltaThisWeek !== 0;
  const deltaUp = (deltaThisWeek ?? 0) >= 0;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-heading text-[15px] font-normal text-foreground">
          {roundName ?? "Your raise"}
          <span className="ml-2 font-sans text-xs text-muted-foreground">· {verdict}</span>
        </h2>
        {showDelta ? (
          <span
            className={
              deltaUp
                ? "rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium tabular-nums text-emerald-600 dark:text-emerald-400"
                : "rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400"
            }
          >
            {deltaUp ? "+" : "−"}
            {usdCompact(Math.abs(deltaThisWeek ?? 0))} this week
          </span>
        ) : null}
      </div>

      <div className="rounded-xl border bg-card p-4">
        <p className="flex items-baseline gap-2">
          <span className="text-2xl font-medium tabular-nums text-primary">{usd(committedTotal)}</span>
          <span className="text-sm tabular-nums text-muted-foreground">
            of {usd(targetTotal)} committed · {displayPct}%
          </span>
        </p>
        <div
          className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
          title={`${usdCompact(paid)} paid · ${usdCompact(secured - paid)} committed · ${usdCompact(
            Math.max(0, planned - secured),
          )} planned · ${usdCompact(targetTotal)} target`}
        >
          <div className="h-full bg-primary" style={{ width: `${segments.paidPct}%` }} />
          <div className="h-full bg-primary/40" style={{ width: `${segments.committedPct}%` }} />
          <div className="h-full bg-primary/15" style={{ width: `${segments.plannedPct}%` }} />
        </div>
      </div>
    </section>
  );
}
