"use client";

import { ArrowRight } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STAGE_LABEL } from "@/lib/round/benchmarks";
import type { FundingStage } from "@/lib/round/benchmarks";
import { number, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

const GOAL_STAGES: FundingStage[] = ["pre_seed", "seed", "series_a", "series_b"];

/**
 * The spine: Today → the gap to fill → your funding goal. The goal is a funding
 * milestone that implies an ARR target (editable); the gap is what's left to
 * fill by the deadline.
 */
export function GapBanner({
  currentArr,
  currentCustomers,
  editable,
  onCurrentArr,
  onCustomers,
  projectedArr,
  target,
  horizon,
  goalStage,
  onStageChange,
  onTargetChange,
  onHorizonChange,
  narrative,
  usingActuals,
  paceActual,
  pacePlan,
  arrDelta,
  stale,
  logControl,
}: {
  currentArr: number;
  currentCustomers: number;
  editable: boolean; // false once actuals are logged (Today is then a fact)
  onCurrentArr: (v: number) => void;
  onCustomers: (n: number) => void;
  projectedArr: number;
  target: number;
  horizon: number;
  goalStage: FundingStage;
  onStageChange: (s: FundingStage) => void;
  onTargetChange: (v: number) => void;
  onHorizonChange: (v: number) => void;
  narrative: boolean;
  usingActuals: boolean;
  paceActual: number | null; // new customers/mo over the last logged interval
  pacePlan: number | null; // the plan's new customers/mo
  arrDelta: number | null; // actual ARR − plan ARR at the last logged month
  stale: boolean; // current month not yet logged
  logControl: React.ReactNode; // a LogMonth trigger
}) {
  const gap = Math.max(0, target - projectedArr);
  const onTrack = gap <= 0;
  const hasPace = usingActuals && paceActual != null;
  const aheadOfPace = hasPace && pacePlan != null && paceActual >= pacePlan;

  return (
    <div className="grid items-stretch gap-3 @3xl/panel:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1.2fr]">
      {/* Today — current ARR, stated directly (not derived from a per-customer price). */}
      <Cell label="Today">
        {editable ? (
          <div className="flex items-center gap-1">
            <span className="text-sm text-muted-foreground">$</span>
            <Input
              type="number"
              inputMode="decimal"
              step={10_000}
              value={Number.isFinite(currentArr) ? currentArr : ""}
              onChange={(e) => onCurrentArr(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
              className="h-9 w-32 text-xl font-normal tabular-nums"
            />
            <span className="text-sm text-muted-foreground">ARR</span>
          </div>
        ) : (
          <p className="text-2xl font-normal tabular-nums text-foreground">{usdCompact(currentArr)}</p>
        )}
        {editable ? (
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            from <MiniNum value={currentCustomers} onChange={onCustomers} width="w-12" /> existing customers
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{number(currentCustomers)} customers · anchored to your logged actuals</p>
        )}
      </Cell>

      <Arrow />

      {/* Pace — are you adding customers fast enough? (only meaningful with actuals) */}
      <Cell label="Pace" tone={hasPace ? (aheadOfPace ? "good" : "warn") : undefined}>
        {hasPace ? (
          <>
            <p className={cn("text-2xl font-normal tabular-nums", aheadOfPace ? "text-primary" : "text-foreground")}>{paceActual.toFixed(1)}/mo</p>
            <p className="text-xs text-muted-foreground">
              vs plan {pacePlan?.toFixed(1) ?? "—"}/mo
              {arrDelta != null ? <> · {arrDelta >= 0 ? "+" : "−"}{usdCompact(Math.abs(arrDelta))} vs plan</> : null}
            </p>
            {stale ? <div className="mt-1.5">{logControl}</div> : null}
          </>
        ) : (
          <>
            <p className="text-sm text-foreground">Not tracked yet</p>
            <p className="mb-1.5 text-xs text-muted-foreground">Log a month to track plan vs. reality.</p>
            {logControl}
          </>
        )}
      </Cell>

      <Arrow />

      {/* Gap */}
      <Cell label="Gap to fill" tone={onTrack ? "good" : "warn"}>
        <p className={cn("text-2xl font-normal tabular-nums", onTrack ? "text-primary" : "text-foreground")}>
          {onTrack ? "On track" : usdCompact(gap)}
        </p>
        <p className="text-xs text-muted-foreground">
          {onTrack ? `reaches goal within ${horizon} mo` : `to fill in ${horizon} mo`}
        </p>
      </Cell>

      <Arrow />

      {/* Goal */}
      <Cell label="Goal">
        <div className="flex items-center gap-1.5">
          <span className="text-sm text-muted-foreground">$</span>
          <Input
            type="number"
            inputMode="decimal"
            step={100_000}
            value={Number.isFinite(target) ? target : ""}
            onChange={(e) => onTargetChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
            className="h-8 w-28 text-lg font-medium tabular-nums"
          />
          <span className="text-sm text-muted-foreground">ARR</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          to raise a
          <Select value={goalStage} onValueChange={(v) => onStageChange(v as FundingStage)}>
            <SelectTrigger className="h-6 w-auto gap-1 px-2 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GOAL_STAGES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STAGE_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          by
          <Input
            type="number"
            inputMode="numeric"
            value={Number.isFinite(horizon) ? horizon : ""}
            onChange={(e) => onHorizonChange(e.target.value === "" ? 1 : Math.max(1, Math.round(Number(e.target.value))))}
            className="h-6 w-12 px-1 text-center text-xs tabular-nums"
          />
          mo
        </div>
        {narrative ? (
          <p className="mt-1 text-xs text-muted-foreground/80">{STAGE_LABEL[goalStage]} is priced on team & market — ARR is a guide, not a gate.</p>
        ) : null}
      </Cell>
    </div>
  );
}

function Cell({ label, tone, children }: { label: string; tone?: "good" | "warn"; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card px-4 py-3",
        tone === "warn" && "border-foreground/15",
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Arrow() {
  return (
    <div className="hidden items-center justify-center text-muted-foreground/50 @2xl/panel:flex">
      <ArrowRight className="size-5" />
    </div>
  );
}

function MiniNum({ value, onChange, width = "w-12", step = 1 }: { value: number; onChange: (n: number) => void; width?: string; step?: number }) {
  return (
    <Input
      type="number"
      inputMode="decimal"
      step={step}
      value={Number.isFinite(value) ? value : ""}
      onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
      className={`${width} h-6 px-1 text-center text-xs tabular-nums`}
    />
  );
}
