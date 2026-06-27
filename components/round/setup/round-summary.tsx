"use client";

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import type { FillSummary } from "@/lib/round/select";
import { spring } from "@/lib/motion";
import { pct, usdCompact } from "@/lib/format";

/** Raise-wide traction pulled from the DB (round sources + investor CRM). */
export interface RoundTraction {
  /** Σ roundSources.targetAmount — what the pipeline buckets aim to fill. */
  targetTotal: number;
  /** Σ investors.committedAmount — dollars committed in the CRM pipeline. */
  committedTotal: number;
  sourceCount: number;
  /** Investors at "Committed" in the CRM. */
  crmCommitted: number;
  /** Investors anywhere in the active funnel (engaged statuses). */
  crmEngaged: number;
}

/** "$400K under target" / "At target" / "$400K over target". */
export function fillDeltaLabel(fill: FillSummary): string {
  if (fill.status === "at") return "At target";
  const gap = usdCompact(Math.abs(fill.delta));
  return fill.status === "below" ? `${gap} under target` : `${gap} over target`;
}

/** The shared below/at/above verdict badge. Renders nothing without a target. */
export function FillBadge({ fill }: { fill: FillSummary }) {
  if (fill.status === "no-target") return null;
  // Oversubscription is signal, not error — "above" keeps the default accent.
  return (
    <Badge variant={fill.status === "below" ? "secondary" : "default"}>
      {fillDeltaLabel(fill)}
    </Badge>
  );
}

/** One label → figure row in the summary grid. */
function StatRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xs tabular-nums text-foreground">{children}</span>
    </div>
  );
}

/**
 * The total summary of the live raise: target vs the checks meant to fill the
 * cap table (planned / committed / paid as a stacked bar) and the CRM-side
 * traction, so target, breakdown, and pipeline read as one scannable picture.
 *
 * `onReconcileTarget` (when given) wires the one-click "Match target" reconcile
 * on the pipeline-drift chip — the highest-value honest signal on the page.
 */
export function RoundSummary({
  fill,
  traction,
  onReconcileTarget,
}: {
  fill: FillSummary;
  traction: RoundTraction;
  onReconcileTarget?: (target: number) => void;
}) {
  const { target, planned, secured, paid } = fill;
  // Cumulative-capped segment widths so an over-target round pins at 100%.
  const paidPct = target > 0 ? Math.min(100, (paid / target) * 100) : 0;
  const committedPct =
    target > 0 ? Math.min(100 - paidPct, ((secured - paid) / target) * 100) : 0;
  const plannedPct =
    target > 0
      ? Math.min(100 - paidPct - committedPct, ((planned - secured) / target) * 100)
      : 0;

  const tractionEmpty = traction.sourceCount === 0 && traction.committedTotal === 0;
  // Pipeline buckets aiming at a different total than this round's target is
  // usually stale data — worth a quiet, dismissible flag with a one-click fix.
  const bucketsDrift =
    target > 0 &&
    traction.targetTotal > 0 &&
    Math.abs(traction.targetTotal - target) > target * 0.005;
  const [driftDismissed, setDriftDismissed] = React.useState(false);
  // The chip reappears if the underlying drift changes after a dismiss — reset
  // by comparing the live key against the one captured at last render (the
  // documented "adjust state during render" pattern, no ref reads in render).
  const driftKey = `${target}:${traction.targetTotal}`;
  const [lastDriftKey, setLastDriftKey] = React.useState(driftKey);
  if (lastDriftKey !== driftKey) {
    setLastDriftKey(driftKey);
    if (driftDismissed) setDriftDismissed(false);
  }
  const driftDelta = traction.targetTotal - target;
  const showDrift = bucketsDrift && !driftDismissed;

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-muted/20 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">
          Round summary
        </span>
        <FillBadge fill={fill} />
      </div>

      {target > 0 ? (
        <span
          className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
          title={`${usdCompact(paid)} paid · ${usdCompact(secured - paid)} committed · ${usdCompact(
            Math.max(0, planned - secured),
          )} planned · ${usdCompact(target)} target`}
        >
          <motion.span
            className="bg-primary"
            animate={{ width: `${paidPct}%` }}
            transition={spring.gentle}
          />
          <motion.span
            className="bg-primary/40"
            animate={{ width: `${committedPct}%` }}
            transition={spring.gentle}
          />
          <motion.span
            className="bg-primary/15"
            animate={{ width: `${plannedPct}%` }}
            transition={spring.gentle}
          />
        </span>
      ) : null}

      {/* Three honest figures as a tight label → figure grid (was a run-on). */}
      <div className="flex flex-col gap-1.5">
        <StatRow label="Checks planned">
          {planned > 0
            ? usdCompact(planned)
            : target > 0
              ? `— · ${usdCompact(target)} to plan`
              : "—"}
        </StatRow>
        <StatRow label="Secured">
          {usdCompact(secured)}{" "}
          <span className="text-muted-foreground">({usdCompact(paid)} paid)</span>
        </StatRow>
        <StatRow label="Pipeline committed">
          {tractionEmpty ? (
            <Link
              href="/overview"
              className="text-primary underline-offset-2 hover:underline"
            >
              Track sources →
            </Link>
          ) : (
            <>
              {usdCompact(traction.committedTotal)}
              {target > 0 ? (
                <span className="text-muted-foreground">
                  {" "}
                  · {pct(traction.committedTotal / target, 0)} of target
                </span>
              ) : null}
            </>
          )}
        </StatRow>
        {!tractionEmpty ? (
          <StatRow label="Engaged">
            {traction.crmCommitted} committed / {traction.crmEngaged} engaged{" "}
            <Link
              href="/overview"
              className="text-primary underline-offset-2 hover:underline"
            >
              View →
            </Link>
          </StatRow>
        ) : null}
      </div>

      {/* Pipeline-vs-round drift, promoted from a whisper to a one-click fix. */}
      <AnimatePresence initial={false}>
        {showDrift ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring.gentle}
            className="overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-400">
              <span className="min-w-0">
                Pipeline buckets target{" "}
                <span className="tabular-nums">{usdCompact(traction.targetTotal)}</span>{" "}
                <span className="text-muted-foreground">
                  ({driftDelta > 0 ? "+" : "−"}
                  {usdCompact(Math.abs(driftDelta))} vs this round)
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {onReconcileTarget ? (
                  <button
                    type="button"
                    onClick={() => onReconcileTarget(traction.targetTotal)}
                    className="font-medium text-amber-700 underline-offset-2 hover:underline dark:text-amber-400"
                  >
                    Match target
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setDriftDismissed(true)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Dismiss
                </button>
              </span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
