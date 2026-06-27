"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronDown, X } from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import type { Round } from "@/lib/round/types";
import { roundFillSummary } from "@/lib/round/select";
import { pct, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Derived position in the raise: filled earlier rounds are closed, the first
 * unfilled round is the live raise, everything after is a modeling assumption. */
export type RoundStage = "closed" | "raising" | "modeled";

export interface RoundFunding {
  raised: number; // sum of all checks (any status)
  investorCount: number;
  target: number; // 0 = no target set
  secured: number; // committed + paid
  paid: number;
}

const STAGE_LABEL: Record<RoundStage, string> = {
  closed: "Closed",
  raising: "Raising now",
  modeled: "Modeled",
};

/**
 * One financing round as a self-contained collapsible card. The header stays
 * glanceable while collapsed — name, kind, stage, funding progress, % sold,
 * valuation — and the body (terms + investments) lives inside, so a round and
 * its details read as one unit. Move/remove reveal on hover/focus and sit
 * outside the trigger (no nested buttons); the chevron is the only
 * always-visible control, keeping the destructive remove out of the collapse
 * hot zone. The raising round gets an accent border so the live raise is the
 * visual anchor and later rounds read as modeling.
 */
export function RoundCard({
  round,
  stage,
  funding,
  soldPct,
  valuation,
  open,
  onOpenChange,
  canUp,
  canDown,
  onMove,
  onRemove,
  children,
}: {
  round: Round;
  stage: RoundStage;
  funding: RoundFunding;
  /** Fully-diluted ownership sold by this round's investments (0..1). */
  soldPct: number;
  /** Headline valuation figure, e.g. { value: "$12M", label: "post" }. */
  valuation: { value: string; label: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canUp: boolean;
  canDown: boolean;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const { raised, investorCount, target, secured, paid } = funding;
  const remaining = Math.max(0, target - secured);
  const fill = roundFillSummary({ target, planned: raised, secured, paid });

  // Summary tokens: figures in foreground, labels muted, and absent facts
  // omitted entirely (no "— sold" dash salad).
  const stats: React.ReactNode[] = [];
  const addStat = (node: React.ReactNode) => {
    if (stats.length > 0)
      stats.push(
        <span
          key={`sep-${stats.length}`}
          aria-hidden
          className="text-muted-foreground/50"
        >
          ·
        </span>,
      );
    stats.push(node);
  };

  if (target > 0) {
    addStat(
      <span
        key="secured"
        title={`${usdCompact(paid)} paid · ${usdCompact(
          secured - paid,
        )} committed · ${usdCompact(raised - secured)} planned`}
      >
        <span className="text-foreground">{usdCompact(secured)}</span> of{" "}
        <span className="text-foreground">{usdCompact(target)}</span> committed
      </span>,
    );
    if (remaining > 0)
      addStat(
        <span key="fill">
          <span className="text-foreground">{usdCompact(remaining)}</span> to fill
        </span>,
      );
    else addStat(<span key="filled">Filled</span>);
    // Planned checks vs target — surfaces oversubscription (or planned cover)
    // that the secured-only stats above can't show.
    if (fill.status === "above")
      addStat(
        <span key="over" title="Sum of all checks, including planned">
          <span className="text-foreground">{usdCompact(fill.delta)}</span> over
          target
        </span>,
      );
    else if (raised > secured)
      addStat(
        <span key="planned" title="Sum of all checks, including planned">
          <span className="text-foreground">{usdCompact(raised)}</span> planned
        </span>,
      );
  } else if (raised > 0) {
    addStat(
      <span key="raised">
        <span className="text-foreground">{usdCompact(raised)}</span> raised
      </span>,
    );
    addStat(
      <span key="investors">
        {investorCount} investor{investorCount === 1 ? "" : "s"}
      </span>,
    );
  } else {
    addStat(<span key="empty">No investments yet</span>);
  }
  if (soldPct > 0)
    addStat(
      <span key="sold" title="Ownership at exit, fully diluted">
        <span className="text-foreground">{pct(soldPct)}</span> sold
      </span>,
    );
  if (valuation)
    addStat(
      <span key="valuation">
        <span className="text-foreground">{valuation.value}</span> {valuation.label}
      </span>,
    );

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} asChild>
      <section
        className={cn(
          "rounded-lg border bg-card transition-shadow data-[state=open]:shadow-sm",
          stage === "raising" && "border-primary/40",
        )}
      >
        <header className="group/head flex items-center justify-between gap-3 px-5 py-3.5">
          <CollapsibleTrigger className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-medium text-foreground">
                {round.name}
              </span>
              <Badge variant={round.kind === "priced" ? "default" : "secondary"}>
                {round.kind === "priced" ? "Priced" : "SAFE"}
              </Badge>
              <span
                className={cn(
                  "text-[11px] font-medium",
                  stage === "raising"
                    ? "text-primary"
                    : "text-muted-foreground/70",
                )}
              >
                {STAGE_LABEL[stage]}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-muted-foreground">
              {stats}
            </span>
            {target > 0 ? (
              (() => {
                // Cumulative caps keep over-target rounds pinned at 100%.
                const paidPct = Math.min(100, (paid / target) * 100);
                const committedPct = Math.min(
                  100 - paidPct,
                  ((secured - paid) / target) * 100,
                );
                const plannedPct = Math.min(
                  100 - paidPct - committedPct,
                  ((raised - secured) / target) * 100,
                );
                return (
                  <span
                    className="mt-0.5 flex h-1 w-full max-w-sm overflow-hidden rounded-full bg-muted"
                    title={`${usdCompact(paid)} paid · ${usdCompact(
                      secured - paid,
                    )} committed · ${usdCompact(
                      Math.max(0, raised - secured),
                    )} planned · ${usdCompact(remaining)} open`}
                  >
                    <span className="bg-primary" style={{ width: `${paidPct}%` }} />
                    <span
                      className="bg-primary/40"
                      style={{ width: `${committedPct}%` }}
                    />
                    <span
                      className="bg-primary/15"
                      style={{ width: `${plannedPct}%` }}
                    />
                  </span>
                );
              })()
            ) : null}
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center">
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100">
              <button
                type="button"
                onClick={() => onMove(-1)}
                disabled={!canUp}
                aria-label="Move up"
                className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
              >
                <ArrowUp className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onMove(1)}
                disabled={!canDown}
                aria-label="Move down"
                className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
              >
                <ArrowDown className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${round.name}`}
                className="rounded p-1 text-muted-foreground hover:text-destructive"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <CollapsibleTrigger
              className="group/toggle ml-1.5"
              aria-label={`Toggle ${round.name}`}
            >
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-hover/head:text-foreground group-data-[state=open]/toggle:rotate-180" />
            </CollapsibleTrigger>
          </div>
        </header>
        <CollapsibleContent>
          <div className="border-t p-5">{children}</div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
