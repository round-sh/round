"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { StageBar } from "@/components/round/stage-bar";
import { LeverSlider } from "@/components/round/lever-row";
import { FloorProposal } from "@/components/round/floor-proposal";
import { useRound } from "@/components/round/round-provider";
import { DataGrid, type GridColumn } from "@/components/ui/data-grid";
import { Badge, type badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { months, pct, usdCompact, shares } from "@/lib/format";
import { finalStageIndex, finalStageLabel, teamFloorVerdict } from "@/lib/round/select";
import type { Round, SecondaryRow } from "@/lib/round/types";
import { cn } from "@/lib/utils";

type BadgeVariant = NonNullable<Parameters<typeof badgeVariants>[0]>["variant"];

/**
 * Shared floor tone — the single source for the meets/near/under verdict's
 * badge label, badge variant, and metric color, so the three places that show
 * it (verdict strip, scenario cards, metrics) can't drift apart.
 */
function floorTone(
  v: { meets: boolean; near: boolean; gap: number },
  floor: number,
): { label: string; badgeVariant: BadgeVariant; tone: "ok" | "bad" } {
  if (v.meets) return { label: `Clears ${pct(floor, 0)}`, badgeVariant: "default", tone: "ok" };
  if (v.near) return { label: "At floor", badgeVariant: "default", tone: "ok" };
  return { label: `Under by ${pct(v.gap)}`, badgeVariant: "destructive", tone: "bad" };
}

export default function Page() {
  const { scenario, model, scenarios, activeId, setActiveId, modelFor, update } = useRound();

  const [showSecondary, setShowSecondary] = React.useState(false);

  const floor = scenario.teamFloor;
  const bridge = model.founder.bridge;
  const founderFinal = model.founder.founderPctFinal;
  const verdict = teamFloorVerdict(model, floor);
  const { teamPct: teamFinal, meets, near: atFloor } = verdict;
  const tone = floorTone(verdict, floor);

  const finalLabel = finalStageLabel(model);

  // The single biggest founder-ownership drop across the bridge — the one event
  // worth negotiating. Indexed against bridge[]; -1 when there's nothing to flag.
  const biggestDropIdx = React.useMemo(() => {
    let idx = -1;
    let max = 0.0005; // ignore sub-rounding drops
    for (let i = 1; i < bridge.length; i++) {
      const drop = bridge[i - 1].founderPct - bridge[i].founderPct;
      if (drop > max) {
        max = drop;
        idx = i;
      }
    }
    return idx;
  }, [bridge]);

  // Map a bridge stage back to its priced round so we can name the dilution
  // cause (pool refresh / secondary). Stage 0 is "Today"; priced rounds follow
  // in order, so stage i ≥ 1 maps to the i-th priced round.
  const pricedRounds = React.useMemo(
    () =>
      scenario.rounds
        .filter((r) => r.kind === "priced")
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [scenario.rounds],
  );
  const dropCause = (stageIdx: number): string | null => {
    const round = pricedRounds[stageIdx - 1];
    if (!round) return null;
    const pool = round.poolRefreshTargetPct ?? 0;
    const sec = round.founderSecondaryPct ?? 0;
    if (pool > 0 && pool >= sec) return "mostly pool refresh";
    if (sec > 0) return "mostly secondary";
    return null;
  };

  const secondaryCols: GridColumn<SecondaryRow>[] = [
    {
      id: "sellPct",
      header: "Sell",
      align: "right",
      get: (r) => r.sellPct,
      cell: (r) => pct(r.sellPct, 0),
    },
    {
      id: "sharesSold",
      header: "Shares sold",
      align: "right",
      get: (r) => r.sharesSold,
      cell: (r) => shares(r.sharesSold),
    },
    {
      id: "cash",
      header: "Cash now",
      align: "right",
      get: (r) => r.cash,
      cell: (r) => usdCompact(r.cash),
    },
    {
      id: "retained",
      header: "Founder % kept",
      align: "right",
      get: (r) => r.founderPctRetained,
      cell: (r) => pct(r.founderPctRetained),
    },
  ];

  return (
    <>
      {/* 1 — Verdict strip + the four headline numbers for the active scenario. */}
      <div className="flex flex-col gap-4">
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3",
            meets || atFloor ? "border-primary/40 bg-primary/5" : "border-destructive/40 bg-destructive/5",
          )}
        >
          <p className="text-sm text-foreground">
            <span className="font-medium">{scenario.name}</span> keeps the team at{" "}
            <span className="font-medium tabular-nums">{pct(teamFinal)}</span> by{" "}
            <span className="font-medium">{finalLabel}</span> —{" "}
            {meets ? "above" : atFloor ? "right at" : "below"} your {pct(floor, 0)} floor.
          </p>
          <Badge variant={tone.badgeVariant}>{meets ? "Clears floor" : tone.label}</Badge>
        </div>

        {/* Under-floor → one approved step to close the gap, in the same glance. */}
        <FloorProposal
          scenario={scenario}
          floor={floor}
          teamFinal={teamFinal}
          meets={meets || atFloor}
          onApply={(rounds: Round[]) => update({ rounds })}
        />

        <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
          <StatCard label="Founder % final" value={pct(founderFinal)} accent />
          <StatCard
            label="Team % vs floor"
            value={pct(teamFinal)}
            sub={`Floor ${pct(floor, 0)}`}
          />
          <StatCard label="Runway" value={months(model.useOfFunds.runwayMonths)} sub="at current burn" />
          <StatCard
            label="Founder net at exit"
            value={usdCompact(model.founder.founderRetainedValueAtExit)}
            sub={`at ${usdCompact(scenario.exitValuation)} exit${
              model.founder.founderSecondaryCash > 0
                ? ` · + ${usdCompact(model.founder.founderSecondaryCash)} secondary`
                : ""
            }`}
          />
        </div>
      </div>

      {/* 2 — Scenario compare: the spine. Each card passes/fails against the floor. */}
      <SectionCard
        title="Scenario compare"
        description="Click a scenario to make it active across the studio. Each is judged against your team-ownership floor."
        action={
          <div className="w-56 max-w-full">
            <LeverSlider
              label="Floor"
              value={floor}
              min={0.3}
              max={0.6}
              step={0.01}
              onChange={(v) => update({ teamFloor: v })}
              format={(v) => pct(v, 0)}
            />
          </div>
        }
      >
        <div className="grid gap-3 @md/panel:grid-cols-2 @4xl/panel:grid-cols-3">
          {scenarios.map((s) => {
            const m = modelFor(s.id);
            if (!m) return null;
            const isActive = s.id === activeId;
            const last = finalStageIndex(m);
            const raised = m.returnsTotal.invested;
            const v = teamFloorVerdict(m, floor);
            const t = floorTone(v, floor);
            const team = v.teamPct;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveId(s.id)}
                aria-pressed={isActive}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border p-4 text-left transition-colors",
                  isActive
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "bg-background/40 hover:border-foreground/30",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{s.name}</span>
                  <Badge variant={t.badgeVariant}>{t.label}</Badge>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <Metric label="Founder %" value={pct(m.founder.founderPctFinal)} accent />
                  <Metric
                    label="Team %"
                    value={pct(team)}
                    tone={t.tone}
                  />
                  <Metric label="Raised" value={usdCompact(raised)} />
                  <Metric label="Runway" value={months(m.useOfFunds.runwayMonths)} />
                  <Metric label="Net at exit" value={usdCompact(m.founder.founderRetainedValueAtExit)} />
                </div>
                <StageBar holders={m.holders} stage={last} className="h-6" />
                <span className="text-[11px] text-muted-foreground">
                  {isActive ? "Active across the studio." : "Make active"}
                </span>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* 3 — Dilution bridge: drill-down for the active scenario. */}
      <SectionCard
        title="Dilution bridge"
        description={`How ${scenario.name} loses founder and team ownership stage by stage.`}
      >
        <div className="grid gap-4 @md/panel:grid-cols-2 @4xl/panel:grid-cols-4">
          {bridge.map((b, i) => {
            const prev = i > 0 ? bridge[i - 1] : null;
            const drop = prev ? prev.founderPct - b.founderPct : 0;
            const isBiggest = i === biggestDropIdx;
            const cause = isBiggest ? dropCause(i) : null;
            const isLast = i === bridge.length - 1;
            return (
              <div
                key={`${b.stage}-${i}`}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border bg-background/40 p-4 transition-colors",
                  isBiggest && "ring-1 ring-destructive/30",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground">{b.stage}</p>
                  {prev ? (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                        drop > 0.0005 ? "bg-destructive/10 text-destructive" : "text-muted-foreground",
                      )}
                      title="Founder ownership lost at this stage"
                    >
                      {drop > 0.0005 ? `−${pct(drop)}` : "—"}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Founder</p>
                    <p className="text-2xl font-semibold tabular-nums text-primary">{pct(b.founderPct)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-medium text-muted-foreground">Team</p>
                    <p className="text-2xl font-semibold tabular-nums text-foreground">{pct(b.teamPct)}</p>
                  </div>
                </div>
                <StageBar holders={model.holders} stage={i} />
                {isBiggest ? (
                  <p className="text-[11px] text-muted-foreground">
                    Biggest drop{cause ? ` · ${cause}` : ""}
                  </p>
                ) : isLast && model.founder.founderRetainedValueLastRound > 0 ? (
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {usdCompact(model.founder.founderRetainedValueLastRound)} founder paper value here
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* 4 — Secondary-sale sensitivity: collapsed, secondary. */}
      <SectionCard
        title="Secondary-sale sensitivity"
        description="Cash today vs. ownership kept if founders sell at the last priced round."
        action={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSecondary((v) => !v)}
            className="gap-1"
          >
            {showSecondary ? "Hide" : "Show"}
            <ChevronDown className={cn("size-4 transition-transform", showSecondary && "rotate-180")} />
          </Button>
        }
      >
        {showSecondary ? (
          model.founder.secondarySensitivity.length > 0 ? (
            <DataGrid
              gridId="founder-secondary-sensitivity"
              columns={secondaryCols}
              rows={model.founder.secondarySensitivity}
              initialSort={[{ id: "sellPct", desc: false }]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              No priced round to model a secondary against.
            </p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">
            {model.founder.secondarySensitivity.length} sell levels modeled. Expand to inspect the cash / ownership trade-off.
          </p>
        )}
      </SectionCard>
    </>
  );
}

function Metric({
  label,
  value,
  accent,
  tone,
}: {
  label: string;
  value: string;
  accent?: boolean;
  tone?: "ok" | "bad";
}) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      <span
        className={cn(
          "text-base font-semibold tabular-nums",
          tone === "bad" ? "text-destructive" : accent ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}
