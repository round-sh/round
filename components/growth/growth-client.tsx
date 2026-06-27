"use client";

import * as React from "react";
import { AnimatePresence } from "motion/react";
import { ArrowRight, Sparkles } from "lucide-react";

import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { Button } from "@/components/ui/button";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { useRound } from "@/components/round/round-provider";
import { STAGE_LABEL } from "@/lib/round/benchmarks";
import type { FundingStage } from "@/lib/round/benchmarks";
import { multiple, usd, usdCompact } from "@/lib/format";
import {
  DEFAULT_REVENUE,
  actualsVsPlan,
  buildRevenueContext,
  effectiveAnchor,
  existingBookSeries,
  lifetimeYearsToMonthlyChurn,
  projectRevenue,
  rangeRibbon,
  solveForTarget,
  targetForStage,
  type DriverKey,
  type TargetRequirement,
} from "@/lib/round/revenue-projection";
import type { DriverRange, RevenueConfig } from "@/lib/round/types";
import { cn } from "@/lib/utils";

import { ActualsList } from "./actuals-list";
import { CapSolver } from "./cap-solver";
import { GapBanner } from "./gap-banner";
import { HowToGetThere } from "./how-to-get-there";
import { LogMonth } from "./log-month";
import { MilestoneLadder } from "./milestone-ladder";
import { RevenueMix, type RevenueMixDatum } from "./revenue-mix";
import { TierEditor } from "./tier-editor";
import { TrajectoryChart, type TrajectoryDatum } from "./trajectory-chart";

export type ProposalAction = (id: number) => Promise<{ ok: boolean; error?: string }>;
export interface GrowthProposal {
  id: number;
  summary: string;
}

/** Shift a driver range additively so editing the base keeps the seeded spread. */
function shiftRange(r: DriverRange, newBase: number): DriverRange {
  const d = newBase - r.base;
  return { low: Math.max(0, r.low + d), base: Math.max(0, newBase), high: Math.max(newBase, r.high + d) };
}
const monthIdx = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return y * 12 + mo;
};
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export function GrowthClient({ proposals = [], onApprove, onDismiss }: { proposals?: GrowthProposal[]; onApprove?: ProposalAction; onDismiss?: ProposalAction }) {
  const { scenario, model, update } = useRound();
  const revenue = scenario.revenue ?? DEFAULT_REVENUE;
  const firstTier = revenue.tiers[0];

  const context = React.useMemo(() => buildRevenueContext(scenario, model), [scenario, model]);
  const projection = React.useMemo(() => projectRevenue(revenue, context), [revenue, context]);

  const [showRange, setShowRange] = React.useState(false);
  const { pending, error, run } = useProposalAction();

  const target = revenue.target ?? 1_000_000;
  const horizon = revenue.goalHorizonMonths ?? 18;
  const goalStage = revenue.goalStage ?? "series_a";
  const anchor = effectiveAnchor(revenue);
  const hasActuals = (revenue.actuals?.length ?? 0) > 0;
  const usingActuals = revenue.useActualsAnchor !== false && hasActuals;
  const isEmpty = anchor.currentArr === 0 && !hasActuals && revenue.edited.length === 0;

  // ---- mutations ---------------------------------------------------------
  const patchRevenue = React.useCallback(
    (next: Partial<RevenueConfig>, editedPaths: string[]) => {
      const edited = Array.from(new Set([...revenue.edited, ...editedPaths]));
      update({ revenue: { ...revenue, ...next, edited } });
    },
    [revenue, update],
  );
  const patchTier0 = React.useCallback(
    (patch: Partial<RevenueConfig["tiers"][number]>, path: string) => {
      if (!firstTier) return;
      patchRevenue({ tiers: revenue.tiers.map((t, i) => (i === 0 ? { ...t, ...patch } : t)) }, [path]);
    },
    [revenue, firstTier, patchRevenue],
  );

  // Current book — stated directly, independent of new-customer pricing.
  const setCurrentArr = (v: number) => patchRevenue({ anchor: { ...revenue.anchor, currentArr: v } }, ["anchor.currentArr"]);
  const setCustomers = (n: number) => patchRevenue({ anchor: { ...revenue.anchor, currentCustomers: n } }, ["anchor.currentCustomers"]);
  const setPerMonth = (p: number) => firstTier && patchRevenue({ tiers: revenue.tiers.map((t, i) => (i === 0 ? { ...t, acv: p * 12 } : t)) }, [`tier.${firstTier.id}.acv`]);

  // New-customer mix levers.
  const setNewPerMonth = (a: number) => firstTier && patchTier0({ newAccountsPerMonth: shiftRange(firstTier.newAccountsPerMonth, a) }, `tier.${firstTier.id}.newAccountsPerMonth`);
  const setGrowthPct = (pct: number) => firstTier && patchTier0({ monthlyGrowthPct: { low: pct / 100, base: pct / 100, high: pct / 100 } }, `tier.${firstTier.id}.monthlyGrowthPct`);
  const setLifetimeYears = (l: number) => firstTier && patchTier0({ monthlyLogoChurnPct: shiftRange(firstTier.monthlyLogoChurnPct, lifetimeYearsToMonthlyChurn(l)) }, `tier.${firstTier.id}.monthlyLogoChurnPct`);
  const setExpansionPct = (e: number) => firstTier && patchTier0({ annualNrrPct: shiftRange(firstTier.annualNrrPct, 1 + e / 100) }, `tier.${firstTier.id}.annualNrrPct`);
  const setStage = (s: FundingStage) => patchRevenue({ goalStage: s, target: targetForStage(context.segment, s) }, []);

  // Actuals — log/overwrite a month, edit, delete; latest re-anchors the forecast.
  const logMonth = (month: string, customers: number, mrr: number) =>
    patchRevenue({ actuals: [...(revenue.actuals ?? []).filter((a) => a.month !== month), { month, customers, mrr }], useActualsAnchor: true }, []);
  const deleteActual = (month: string) => patchRevenue({ actuals: (revenue.actuals ?? []).filter((a) => a.month !== month) }, []);
  const toggleActuals = () => patchRevenue({ useActualsAnchor: revenue.useActualsAnchor === false }, []);

  const applyDriver = React.useCallback(
    (key: DriverKey, value: number) => firstTier && patchTier0({ [key]: shiftRange(firstTier[key], value) }, `tier.${firstTier.id}.${key}`),
    [firstTier, patchTier0],
  );
  const applyRequirement = React.useCallback(
    (req: TargetRequirement) => {
      if (!firstTier || !req.reachable) return;
      if (req.kind === "newPerMonth") {
        const funnel = req.requiredValue / (firstTier.conversionPct.base || 1);
        patchTier0({ newAccountsPerMonth: { low: funnel, base: funnel, high: funnel }, monthlyGrowthPct: { low: 0, base: 0, high: 0 } }, `tier.${firstTier.id}.newAccountsPerMonth`);
      } else if (req.kind === "acv") patchTier0({ acv: req.requiredValue }, `tier.${firstTier.id}.acv`);
      else if (req.kind === "nrr") {
        const v = req.requiredValue;
        patchTier0({ annualNrrPct: { low: v, base: v, high: v } }, `tier.${firstTier.id}.annualNrrPct`);
      }
    },
    [firstTier, patchTier0],
  );

  // ---- one verdict, one engine (M3) -------------------------------------
  const solution = React.useMemo(() => solveForTarget(revenue, context, target, horizon), [revenue, context, target, horizon]);
  const basePts = projection.bands.base.points;
  const projectedAtHorizon = solution.projectedArr;
  const goalCrossMonth = solution.crossingMonth;

  // ---- pace + freshness (M1 / M5) ---------------------------------------
  const delta = React.useMemo(() => actualsVsPlan(revenue, context), [revenue, context]);
  const sortedActuals = React.useMemo(() => [...(revenue.actuals ?? [])].sort((a, b) => a.month.localeCompare(b.month)), [revenue.actuals]);
  const firstActual = sortedActuals[0] ?? null;
  const latestActualRow = sortedActuals.at(-1) ?? null;
  const stale = !latestActualRow || latestActualRow.month < thisMonth();

  // ---- re-anchored steer over the remaining horizon (M4) ----------------
  const remainingHorizon = usingActuals && firstActual && latestActualRow ? Math.max(1, horizon - (monthIdx(latestActualRow.month) - monthIdx(firstActual.month))) : horizon;
  const steer = React.useMemo(() => (usingActuals ? solveForTarget(revenue, context, target, remainingHorizon) : null), [usingActuals, revenue, context, target, remainingHorizon]);
  const steerNew = steer?.requirements.find((r) => r.kind === "newPerMonth") ?? null;

  // ---- calendar axis -----------------------------------------------------
  const startDate = React.useMemo(() => {
    if (latestActualRow) {
      const [y, m] = latestActualRow.month.split("-").map(Number);
      return new Date(y, m - 1, 1);
    }
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }, [latestActualRow]);
  const fmtDate = React.useCallback(
    (off: number) => new Date(startDate.getFullYear(), startDate.getMonth() + off, 1).toLocaleString("en-US", { month: "short", year: "2-digit" }).replace(" ", " '"),
    [startDate],
  );
  const nowLabel = fmtDate(0);
  const goalLabel = fmtDate(horizon);
  const crossLabel = goalCrossMonth != null ? fmtDate(goalCrossMonth) : null;
  const steerDeadlineLabel = fmtDate(remainingHorizon);
  const displayMonths = Math.min(basePts.length, Math.max(horizon + 3, (goalCrossMonth ?? 0) + 2));

  const chartData: TrajectoryDatum[] = React.useMemo(() => {
    const ribbon = showRange ? rangeRibbon(revenue, context) : null;
    const existing = existingBookSeries(revenue, context);
    const latestI = latestActualRow ? monthIdx(latestActualRow.month) : null;
    const byOff = new Map<number, { off: number; actual?: number; existing?: number; newBiz?: number; low?: number; high?: number }>();
    const put = (off: number, patch: Partial<{ actual: number; existing: number; newBiz: number; low: number; high: number }>) => byOff.set(off, { ...(byOff.get(off) ?? { off }), ...patch });
    if (latestActualRow && latestI != null) for (const a of sortedActuals) put(monthIdx(a.month) - latestI, { actual: a.mrr * 12 });
    put(0, { existing: anchor.currentArr, newBiz: 0, actual: latestActualRow ? latestActualRow.mrr * 12 : undefined });
    for (let m = 1; m <= displayMonths; m++) {
      const total = basePts[m - 1].arr;
      const ex = Math.min(total, existing[m - 1]?.arr ?? 0);
      put(m, { existing: ex, newBiz: Math.max(0, total - ex), ...(ribbon ? { low: ribbon.low[m - 1]?.arr, high: ribbon.high[m - 1]?.arr } : {}) });
    }
    return [...byOff.values()].sort((a, b) => a.off - b.off).map((d) => ({ label: fmtDate(d.off), actual: d.actual, existing: d.existing, newBiz: d.newBiz, low: d.low, high: d.high }));
  }, [basePts, revenue, context, showRange, anchor.currentArr, displayMonths, fmtDate, sortedActuals, latestActualRow]);

  const mixData: RevenueMixDatum[] = React.useMemo(() => basePts.map((p, i) => ({ label: `M${i + 1}`, recurring: p.arr / 12, services: p.servicesRevenue })), [basePts]);
  const hasServices = !!revenue.services && (revenue.services.backlog > 0 || (revenue.services.ongoingPerMonth ?? 0) > 0);

  const baseVal = projection.bands.base.endingValuation;
  const baseArr = projection.bands.base.endingArr;
  const baseStage = projection.bands.base.endingStage;
  const cap = context.roundCap;
  const covers = projection.capSupport?.coversCap ?? false;
  const narrative = projection.stageContext.narrative;

  const logControl = (
    <LogMonth defaultMonth={thisMonth()} seedCustomers={anchor.currentCustomers} seedMrr={anchor.currentArr / 12} onLog={logMonth} stale={stale} />
  );

  return (
    <>
      <AnimatePresence initial={false}>
        {proposals.map((p) => (
          <AgentProposalBanner key={p.id} summary={p.summary} pending={pending} onApprove={() => onApprove && run(() => onApprove(p.id))} onReject={() => onDismiss && run(() => onDismiss(p.id))} />
        ))}
      </AnimatePresence>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {/* Spine: Today → Pace → Gap → Goal */}
      <GapBanner
        currentArr={anchor.currentArr}
        currentCustomers={anchor.currentCustomers}
        editable={!usingActuals}
        onCurrentArr={setCurrentArr}
        onCustomers={setCustomers}
        projectedArr={projectedAtHorizon}
        target={target}
        horizon={horizon}
        goalStage={goalStage}
        onStageChange={setStage}
        onTargetChange={(v) => patchRevenue({ target: v }, ["target"])}
        onHorizonChange={(v) => patchRevenue({ goalHorizonMonths: v }, ["goalHorizonMonths"])}
        narrative={narrative}
        usingActuals={usingActuals}
        paceActual={delta?.customersAddedPerMonth ?? null}
        pacePlan={delta?.planAddsPerMonth ?? null}
        arrDelta={delta?.arrDelta ?? null}
        stale={stale}
        logControl={logControl}
      />

      {/* Trajectory */}
      <SectionCard
        title="Revenue trajectory"
        description="Where today's plan takes you, against your goal. Log each month to track plan vs. reality."
        defaultOpen
        action={
          isEmpty ? undefined : (
            <div className="flex items-center gap-2">
              {logControl}
              <button type="button" onClick={() => setShowRange((v) => !v)} className={cn("rounded-md border px-2.5 py-1 text-xs font-medium transition-colors", showRange ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
                Range
              </button>
            </div>
          )
        }
      >
        {isEmpty ? (
          <FirstRun onExplore={() => patchRevenue({}, ["explored"])} logControl={logControl} />
        ) : (
          <div className="flex flex-col gap-4">
            <TrajectoryChart data={chartData} target={target} nowLabel={nowLabel} goalLabel={goalLabel} forecastAtGoal={projectedAtHorizon} crossLabel={crossLabel} goalStageLabel={STAGE_LABEL[goalStage]} showRange={showRange} />

            {/* Single verdict (M3), promoted. */}
            <p className="text-sm">
              {goalCrossMonth == null ? (
                <span className="text-foreground">Today's plan doesn't reach {usdCompact(target)} within range — <span className="text-muted-foreground">tighten the new-customer mix below.</span></span>
              ) : solution.onTrack ? (
                <span className="text-primary">On plan to reach {usdCompact(target)} by {crossLabel}.</span>
              ) : (
                <span className="text-foreground">Reaches {usdCompact(target)} by {crossLabel} — <span className="text-destructive">{goalCrossMonth - horizon} mo past your {STAGE_LABEL[goalStage]} target ({goalLabel}).</span></span>
              )}
            </p>

            {/* Re-anchored steering line when managing against actuals (M4). */}
            {usingActuals && steerNew?.reachable && delta != null && delta.customersAddedPerMonth != null ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-foreground/10 bg-muted/40 px-3 py-2 text-sm">
                <span className="text-foreground">
                  To still hit {usdCompact(target)} by {steerDeadlineLabel} <span className="font-medium">from here</span>, you need{" "}
                  <span className="font-medium tabular-nums">{steerNew.requiredValue.toFixed(1)} new customers/mo</span> — you logged{" "}
                  <span className="tabular-nums">{delta.customersAddedPerMonth.toFixed(1)}</span> last month.
                </span>
                {steerNew.requiredValue > (firstTier?.newAccountsPerMonth.base ?? 0) + 0.05 ? (
                  <button type="button" onClick={() => applyRequirement(steerNew)} className="rounded-full border px-2.5 py-0.5 text-xs text-foreground transition-colors hover:bg-muted">
                    Set the plan to this →
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Quiet legend + anchor mode. */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-3">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2.5 rounded-sm bg-[var(--chart-2)]/60" /> existing book</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2.5 rounded-sm bg-primary/70" /> new business</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-primary" /> actuals</span>
              </span>
              {hasActuals ? (
                <button type="button" onClick={toggleActuals} className="underline-offset-2 hover:text-foreground hover:underline">
                  {usingActuals ? "Showing actuals — switch to original plan" : "Showing original plan — re-anchor to actuals"}
                </button>
              ) : null}
            </div>

            {hasActuals ? <ActualsList actuals={sortedActuals} onDelete={deleteActual} /> : null}
          </div>
        )}
      </SectionCard>

      {/* New customer mix */}
      {!isEmpty ? (
        <SectionCard title="New customer mix" description="The customers you'll add to close the gap — separate from your current book. Adjust the mix, or apply a move that hits the goal." defaultOpen>
          <HowToGetThere revenue={revenue} solution={solution} goalLabel={goalLabel} crossLabel={crossLabel} setNewPerMonth={setNewPerMonth} setGrowthPct={setGrowthPct} setPerMonth={setPerMonth} setLifetimeYears={setLifetimeYears} setExpansionPct={setExpansionPct} onApply={applyRequirement} />
        </SectionCard>
      ) : null}

      {/* Assumptions (collapsed) */}
      <SectionCard title="Assumptions" description="The full detail — tiers, pricing model, services, conversion. For when you want to go deeper.">
        <TierEditor revenue={revenue} onPatch={patchRevenue} />
      </SectionCard>

      {hasServices ? (
        <SectionCard title="Revenue mix — recurring vs services" description="Services / one-time revenue is recognized over its window and excluded from ARR." summary={<span className="text-xs text-muted-foreground tabular-nums">{usdCompact(projection.services.recognizedHorizon)} services</span>}>
          <RevenueMix data={mixData} />
        </SectionCard>
      ) : null}

      {/* Valuation & cap (collapsed) */}
      <SectionCard title="Valuation & cap" description="What your ARR implies for valuation and the cap it supports — at the stage each ARR level implies." summary={<span className="text-xs text-muted-foreground tabular-nums">{usd(Math.round(baseVal.mid))} · {multiple(baseArr > 0 ? baseVal.mid / baseArr : 0)} {STAGE_LABEL[baseStage]}</span>}>
        <div className="flex flex-col gap-6">
          <div className="grid gap-3 @lg/panel:grid-cols-2">
            <StatCard label="Implied valuation" value={usd(Math.round(baseVal.mid))} sub={`${multiple(baseArr > 0 ? baseVal.mid / baseArr : 0)} · ${STAGE_LABEL[baseStage]} on recurring ARR`} />
            <StatCard label="Round cap" accent={cap != null && !narrative && covers} className={cap != null && !narrative && !covers ? "border-destructive/60" : undefined} value={cap != null ? usdCompact(cap) : "—"} sub={cap == null ? "Add a priced round in Setup" : narrative ? `${projection.stageContext.label}: priced on team & market, not ARR` : covers ? `Covered at the ${projection.capSupport?.band} band` : "Not yet covered by any band"} />
          </div>
          <MilestoneLadder milestones={projection.milestones} />
          <div className="border-t pt-5">
            <CapSolver config={revenue} context={context} onApplyDriver={applyDriver} />
          </div>
        </div>
      </SectionCard>
    </>
  );
}

/** First-run: don't draw a forecast off seeded air — guide the founder to set real inputs. */
function FirstRun({ onExplore, logControl }: { onExplore: () => void; logControl: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed bg-card/40 p-6">
      <div>
        <p className="text-sm font-medium text-foreground">Start your revenue plan</p>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Set <span className="font-medium text-foreground">today's ARR</span> and your <span className="font-medium text-foreground">funding goal</span> in the bar above (use $0 if you're pre-revenue), then build your new-customer mix. Log a month to start tracking plan vs. reality.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {logControl}
        <Button variant="outline" size="sm" className="gap-1.5" onClick={onExplore}>
          <Sparkles className="size-3.5" /> Explore with sample numbers
        </Button>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <ArrowRight className="size-3" /> or set today's ARR above
        </span>
      </div>
    </div>
  );
}
