"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Check, Loader2 } from "lucide-react";

import { proposeReconcile } from "@/app/(app)/round/actions";
import { Button } from "@/components/ui/button";
import { pct } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The thin reconciliation strip above the cap table. It surfaces the page's one
 * deterministic guardrail — ownership must total 100% at the final stage — and
 * turns it into the propose→approve loop: when off, a quiet "Ask agent to
 * reconcile" button queues a `tasks.add` request the founder reviews in
 * Approvals (no in-app LLM); when clean it shows a calm confidence cue.
 *
 * The off-by alarm always fires when there are holders to judge — a cap table
 * that doesn't total 100% is wrong whether or not a round is priced yet. The
 * calm "Reconciled" cue is held back until a round is priced, so an empty or
 * pre-priced scenario never shows a "100%-of-nothing" badge.
 */
export function CapTableSignal({
  reconciled,
  offBy,
  hasHolders,
  hasPricedRound,
  finalLabel,
  scenarioName,
}: {
  reconciled: boolean;
  /** finalTotalPct − 1: positive = over 100%, negative = under. */
  offBy: number;
  /** Whether there is any ownership to reconcile (avoids alarming an empty scenario). */
  hasHolders: boolean;
  hasPricedRound: boolean;
  finalLabel: string;
  scenarioName: string;
}) {
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  // Nothing to reconcile yet — Setup's empty state guides the founder there.
  if (!hasHolders) return null;

  if (reconciled) {
    // Calm confidence cue is only meaningful once a round is priced.
    if (!hasPricedRound) return null;
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
        <Check className="size-4 shrink-0 text-primary" />
        <span>
          Reconciled — ownership totals 100% at {finalLabel}.
        </span>
      </div>
    );
  }

  const ask = () => {
    setNote(null);
    startTransition(async () => {
      const res = await proposeReconcile({ scenarioName, finalLabel, offBy });
      setNote(
        res.ok
          ? "Asked your agent to reconcile. Review the fix in the approval queue."
          : res.error ?? "Could not reach the agent queue.",
      );
    });
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2",
        // Calm by default — the strip only animates in when state flips to off.
        "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-150 motion-safe:ease-out",
        "@sm/panel:flex-row @sm/panel:items-center @sm/panel:justify-between",
      )}
    >
      <span className="flex items-center gap-2.5 text-xs text-foreground">
        <AlertTriangle className="size-4 shrink-0 text-destructive" />
        <span>
          Off by {pct(offBy)} — ownership doesn&rsquo;t total 100% at {finalLabel}
        </span>
      </span>
      <div className="flex shrink-0 items-center gap-3">
        {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2.5 text-xs"
          disabled={pending}
          onClick={ask}
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Ask agent to reconcile
        </Button>
      </div>
    </div>
  );
}
