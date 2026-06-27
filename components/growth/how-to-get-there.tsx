"use client";

import { Check } from "lucide-react";

import { Slider } from "@/components/ui/slider";
import { number, usd, usdCompact } from "@/lib/format";
import { effectiveAnchor, monthlyChurnToLifetimeYears, type TargetRequirement, type TargetSolution } from "@/lib/round/revenue-projection";
import type { RevenueConfig } from "@/lib/round/types";
import { cn } from "@/lib/utils";

/**
 * The new-customer mix: the required destination (incremental customers) plus the
 * levers that drive it — new customers/mo, growth, price, churn, expansion — as
 * friendly sliders, a live arrive/short verdict (shared with the chart), and the
 * concrete *reachable* moves that close the gap.
 */
export function HowToGetThere({
  revenue,
  solution,
  goalLabel,
  crossLabel,
  setNewPerMonth,
  setGrowthPct,
  setPerMonth,
  setLifetimeYears,
  setExpansionPct,
  onApply,
}: {
  revenue: RevenueConfig;
  solution: TargetSolution;
  goalLabel: string;
  crossLabel: string | null;
  setNewPerMonth: (n: number) => void;
  setGrowthPct: (pct: number) => void;
  setPerMonth: (dollars: number) => void;
  setLifetimeYears: (years: number) => void;
  setExpansionPct: (pct: number) => void;
  onApply: (req: TargetRequirement) => void;
}) {
  const tier = revenue.tiers[0];
  if (!tier) return <p className="text-sm text-muted-foreground">Add a customer tier in Assumptions to model this.</p>;

  const sol = solution;
  const anchor = effectiveAnchor(revenue);
  const monthly = sol.avgAcv / 12;
  const newCustomersNeeded = Math.max(0, Math.ceil((sol.target - anchor.currentArr) / (sol.avgAcv || 1)));
  // Only the moves that can actually close the gap on their own (drop dead-ends).
  const moves = sol.requirements.filter((r) => r.kind !== "customers" && r.reachable);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-foreground">
        To hit <span className="font-medium tabular-nums">{usdCompact(sol.target)}</span> by {goalLabel}, add{" "}
        <span className="font-medium tabular-nums">~{number(newCustomersNeeded)} new customers</span> at{" "}
        <span className="font-medium tabular-nums">{usd(Math.round(monthly))}/mo</span> each — on top of your current{" "}
        <span className="font-medium tabular-nums">{usdCompact(anchor.currentArr)}</span> book.
      </p>

      <div className="grid gap-x-8 gap-y-5 @lg/panel:grid-cols-2">
        <Lever label="New customers / month" value={`${tier.newAccountsPerMonth.base.toFixed(1)}`} sliderValue={tier.newAccountsPerMonth.base} min={0} max={30} step={0.5} onChange={setNewPerMonth} />
        <Lever label="Acquisition growth" value={`+${(tier.monthlyGrowthPct.base * 100).toFixed(1)}%/mo`} sliderValue={tier.monthlyGrowthPct.base * 100} min={0} max={20} step={0.5} onChange={setGrowthPct} hint="how fast your monthly sign-ups grow" />
        <Lever label="Revenue / new customer" value={`${usd(Math.round(tier.acv / 12))}/mo`} sliderValue={tier.acv / 12} min={0} max={20_000} step={100} onChange={setPerMonth} hint="sets the price of future sales only — your current book is unchanged" />
        <Lever label="Avg customer lifetime" value={`${monthlyChurnToLifetimeYears(tier.monthlyLogoChurnPct.base).toFixed(1)} yrs`} sliderValue={monthlyChurnToLifetimeYears(tier.monthlyLogoChurnPct.base)} min={0.5} max={10} step={0.5} onChange={setLifetimeYears} hint={`≈ ${(tier.monthlyLogoChurnPct.base * 100).toFixed(1)}%/mo churn`} />
        <Lever label="Expansion" value={`+${Math.round((tier.annualNrrPct.base - 1) * 100)}%/yr`} sliderValue={Math.round((tier.annualNrrPct.base - 1) * 100)} min={0} max={50} step={1} onChange={setExpansionPct} hint="existing customers growing spend" />
      </div>

      {/* Verdict (shared engine) + reachable moves that close the gap. */}
      <div className={cn("rounded-xl border px-4 py-3", sol.onTrack ? "border-primary/40 bg-primary/5" : "border-foreground/15 bg-card")}>
        {sol.onTrack ? (
          <p className="flex items-center gap-2 text-sm text-foreground">
            <Check className="size-4 text-primary" />
            On plan to reach <span className="font-medium tabular-nums">{usdCompact(sol.target)}</span> by{" "}
            <span className="font-medium tabular-nums">{crossLabel ?? goalLabel}</span>.
          </p>
        ) : (
          <>
            <p className="text-sm text-foreground">
              This mix lands <span className="font-medium tabular-nums">{usdCompact(sol.projectedArr)}</span> by {goalLabel} —{" "}
              <span className="font-medium tabular-nums">{usdCompact(Math.max(0, sol.gap))} short</span>. Any one of these closes it:
            </p>
            {moves.length > 0 ? (
              <div className="mt-2 flex flex-col gap-1.5">
                {moves.map((req) => (
                  <button key={req.kind} type="button" onClick={() => onApply(req)} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted">
                    <span className="text-foreground">
                      {describe(req)}
                      {req.stretch ? <span className="ml-1.5 text-xs text-muted-foreground">· stretch</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">Apply →</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">No single lever closes it — combine a few above, or extend the deadline.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Lever({ label, value, sliderValue, min, max, step, onChange, hint }: { label: string; value: string; sliderValue: number; min: number; max: number; step: number; onChange: (v: number) => void; hint?: string }) {
  // Grow the rail if the value exceeds the default ceiling, so the thumb never
  // silently pins below the number shown beside it.
  const effMax = Math.max(max, Math.ceil(sliderValue / step) * step);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-foreground">{label}</span>
        <span className="text-base font-medium tabular-nums text-primary">{value}</span>
      </div>
      <Slider value={[Math.max(min, sliderValue)]} min={min} max={effMax} step={step} onValueChange={(v) => onChange(v[0])} />
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

function describe(req: TargetRequirement): string {
  switch (req.kind) {
    case "newPerMonth":
      return `${req.requiredValue.toFixed(1)} new customers/mo (you're at ${req.currentValue.toFixed(1)})`;
    case "acv":
      return `Raise revenue to ${usd(Math.round(req.requiredValue / 12))}/mo per customer`;
    case "nrr":
      return `Lift expansion to +${Math.round((req.requiredValue - 1) * 100)}%/yr`;
    default:
      return "";
  }
}
