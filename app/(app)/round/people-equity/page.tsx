"use client";

import * as React from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";

import { useRound } from "@/components/round/round-provider";
import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { StageBar, StageLegend } from "@/components/round/stage-bar";
import { LeverNumber } from "@/components/round/lever-row";
import { DataGrid, type GridColumn } from "@/components/ui/data-grid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { pct, shares as fmtShares } from "@/lib/format";
import { CATEGORY_OPTIONS } from "@/lib/round/constants";
import { finalStageIndex, finalStageLabel, holderByKind, teamFloorVerdict } from "@/lib/round/select";
import { forceFounderPct, poolRefreshTarget, splitFoundersEvenly } from "@/lib/round/cap-math";
import { holderColor } from "@/components/round/colors";
import { proposeEquity, type EquityAsk } from "@/app/(app)/round/actions";
import { cn } from "@/lib/utils";
import type { Founder, Grant } from "@/lib/round/types";

const GRANTED_COLOR = holderColor("esop"); // warm gray
const FREE_COLOR = holderColor("pool"); // light olive line

/** Right-aligned %-figure for a collapsed section header. */
function PctSummary({ value, label }: { value: number; label: string }) {
  return (
    <div className="text-right">
      <div className="text-sm font-medium tabular-nums text-foreground">{pct(value)}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** "4yr · 1yr cliff" / "4yr · no cliff" — compact vesting summary. */
function vestingSummary(g: Grant): string {
  const yr = `${g.vestingYears}yr`;
  if (!g.cliffMonths) return `${yr} · no cliff`;
  const cliff = g.cliffMonths % 12 === 0 ? `${g.cliffMonths / 12}yr` : `${g.cliffMonths}mo`;
  return `${yr} · ${cliff} cliff`;
}

export default function PeopleEquityPage() {
  const { scenario, model, setFounders, setGrants, update } = useRound();

  const [detailIndex, setDetailIndex] = React.useState<number | null>(null);
  const [grantsOpen, setGrantsOpen] = React.useState(false);
  const [asking, setAsking] = React.useState<EquityAsk | null>(null);
  const [askNote, setAskNote] = React.useState<string | null>(null);

  const totalToday = model.totals[0] || 0;
  const finalIdx = finalStageIndex(model);
  const finalLabel = finalStageLabel(model);

  // The one decision-critical signal: does this equity plan still keep the team
  // above its floor after every grant and pool edit dilutes it?
  const floor = scenario.teamFloor;
  const { teamPct: teamFinal, meets, near, gap } = teamFloorVerdict(model, floor);
  const floorOk = meets || near;

  const esopHolder = holderByKind(model, "esop");
  const poolHolder = holderByKind(model, "pool");

  const grantedFinalShares = esopHolder?.shares[finalIdx] ?? 0;
  const unallocatedFinalShares = poolHolder?.shares[finalIdx] ?? 0;
  const poolTotalShares = grantedFinalShares + unallocatedFinalShares;
  const grantedFrac = poolTotalShares > 0 ? grantedFinalShares / poolTotalShares : 0;

  const esopFinalPct = esopHolder?.pct[finalIdx] ?? 0;
  const poolFinalPct = poolHolder?.pct[finalIdx] ?? 0;

  const poolPctToday = totalToday > 0 ? scenario.initialPoolShares / totalToday : 0;

  const pricedRounds = model.pricedRounds;
  const firstPricedId = pricedRounds[0]?.roundId ?? null;
  const roundOptions = pricedRounds.map((r) => ({ value: String(r.roundId), label: r.name }));

  const founders = scenario.founders;
  const pool = scenario.initialPoolShares;

  // Header summaries — allocation at a glance even while sections are collapsed.
  const foundersPctToday =
    totalToday > 0 ? founders.reduce((a, f) => a + f.shares, 0) / totalToday : 0;
  const grantedPct = scenario.grants.reduce((a, g) => a + g.count * g.equityPctEach, 0);

  // Editing one founder's % trades shares with the pool at a fixed total, so the
  // typed % sticks and other founders' percentages don't move. One atomic patch —
  // founders and pool must change together or the model recomputes mid-edit.
  const setFounderPct = (row: Founder, p: number) => {
    const next = forceFounderPct(founders, row, p, pool);
    update({ founders: next.founders, initialPoolShares: next.poolShares });
  };

  const splitEvenly = () => setFounders(splitFoundersEvenly(founders));

  const patchGrant = (i: number, next: Grant) =>
    setGrants(scenario.grants.map((g, idx) => (idx === i ? next : g)));

  // Expand the grants section via controlled state (no Radix data-slot poke),
  // then scroll it into view on the next frame once it's rendered open.
  const grantsAnchorId = "equity-packages";
  const focusGrants = () => {
    setGrantsOpen(true);
    requestAnimationFrame(() => {
      document.getElementById(grantsAnchorId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  // Ask the local agent to draft a pool refresh / grant ladder — routes through
  // the approval queue (never an in-app LLM); the founder reviews it in Approvals.
  const askAgent = (ask: EquityAsk) => {
    setAsking(ask);
    setAskNote(null);
    // Seed the ask with a conventional ~10% pool benchmark (the agent adjusts to
    // clear the floor). Passing the pool's *current* fraction would solve to its
    // existing share count — a no-op target that misleads the proposal text.
    const targetPoolShares =
      ask === "pool-refresh" ? poolRefreshTarget(model, 0.1) : undefined;
    proposeEquity(ask, {
      scenarioName: scenario.name,
      finalLabel,
      teamPct: teamFinal,
      floor,
      targetPoolShares,
    })
      .then((res) => {
        setAskNote(
          res.ok
            ? ask === "pool-refresh"
              ? "Asked your agent to propose a pool refresh. Review it in the approval queue."
              : "Asked your agent to draft a grant ladder. Review it in the approval queue."
            : res.error ?? "Could not reach the agent queue.",
        );
      })
      .catch((err: unknown) => setAskNote(err instanceof Error ? err.message : String(err)))
      .finally(() => setAsking(null));
  };

  // --- Founders columns ---
  const founderCols: GridColumn<Founder>[] = [
    {
      id: "name",
      header: "Founder",
      kind: "text",
      get: (r) => r.name,
      set: (r, v) => ({ ...r, name: String(v) }),
    },
    {
      id: "kind",
      header: "Role",
      width: 150,
      options: [
        { value: "founder", label: "Founder" },
        { value: "cofounder", label: "Co-founder" },
      ],
      get: (r) => r.kind,
      set: (r, v) => ({ ...r, kind: v === "founder" ? "founder" : "cofounder" }),
    },
    {
      id: "shares",
      header: "Shares",
      kind: "shares",
      align: "right",
      width: 150,
      get: (r) => r.shares,
      set: (r, v) => ({ ...r, shares: Number(v) }),
    },
    {
      id: "pctToday",
      header: "% today",
      kind: "percent",
      align: "right",
      width: 110,
      get: (r) => (totalToday > 0 ? r.shares / totalToday : 0),
      commit: (r, v) => setFounderPct(r, Number(v)),
    },
  ];

  // --- Grants (equity packages) columns ---
  const grantCols: GridColumn<Grant>[] = [
    {
      id: "role",
      header: "Role",
      kind: "text",
      get: (r) => r.role,
      set: (r, v) => ({ ...r, role: String(v) }),
    },
    {
      id: "count",
      header: "Heads",
      kind: "number",
      align: "right",
      width: 90,
      get: (r) => r.count,
      set: (r, v) => ({ ...r, count: Number(v) }),
    },
    {
      id: "equityPctEach",
      header: "Equity each",
      kind: "percent",
      align: "right",
      width: 120,
      get: (r) => r.equityPctEach,
      set: (r, v) => ({ ...r, equityPctEach: Number(v) }),
    },
    {
      id: "totalPct",
      header: "Total %",
      kind: "percent",
      align: "right",
      width: 100,
      get: (r) => r.count * r.equityPctEach,
    },
    {
      id: "vesting",
      header: "Vesting",
      width: 140,
      get: (r) => vestingSummary(r),
      cell: (r) => (
        <button
          type="button"
          onClick={() => {
            // Resolve by object identity, not value — two structurally identical
            // grants must open their own detail row, never the first match.
            const i = scenario.grants.findIndex((g) => g === r);
            if (i >= 0) setDetailIndex(i);
          }}
          className="rounded-sm text-left text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring"
          title="Edit vesting, cliff, and strike"
        >
          {vestingSummary(r)}
        </button>
      ),
    },
    {
      id: "category",
      header: "Category",
      width: 140,
      options: CATEGORY_OPTIONS,
      get: (r) => r.category ?? "Headcount",
      set: (r, v) => ({ ...r, category: String(v) }),
    },
    {
      id: "beforeRoundId",
      header: "Granted before",
      width: 150,
      options: roundOptions,
      get: (r) => (r.beforeRoundId != null ? String(r.beforeRoundId) : roundOptions[0]?.value ?? ""),
      set: (r, v) => ({ ...r, beforeRoundId: v === "" ? null : Number(v) }),
    },
  ];

  const newFounder = (): Founder => ({ name: "New founder", kind: "cofounder", shares: 0 });
  const newGrant = (): Grant => ({
    role: "New role",
    count: 1,
    equityPctEach: 0.005,
    vestingYears: 4,
    cliffMonths: 12,
    category: "Headcount",
    beforeRoundId: firstPricedId,
  });

  return (
    <>
      {/* Floor verdict — the deterministic "are you keeping enough?" signal,
          turning destructive the moment an edit pushes the team below the floor.
          Color cross-fades over 200ms so balancing an edit feels like an exhale. */}
      <div
        className={cn(
          "mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 transition-colors duration-200 ease-out",
          floorOk ? "border-primary/40 bg-primary/5" : "border-destructive/40 bg-destructive/5",
        )}
      >
        <p className="text-sm text-foreground">
          This plan {meets ? "keeps" : "drops"} the team to{" "}
          <span className="font-medium tabular-nums">{pct(teamFinal)}</span> by{" "}
          <span className="font-medium">{finalLabel}</span> —{" "}
          {meets ? "above" : near ? "right at" : "under"} your {pct(floor, 0)} floor
          {!floorOk ? <> by <span className="font-medium tabular-nums">{pct(gap)}</span></> : null}.
        </p>
        <Badge variant={floorOk ? "default" : "destructive"}>
          {meets ? "Clears floor" : near ? "At floor" : `Under by ${pct(gap)}`}
        </Badge>
      </div>

      <div className="grid gap-6 @4xl/panel:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        {/* LEFT — itemize */}
        <div className="flex flex-col gap-6">
          <SectionCard
            title="Founders"
            description="Named founders and their starting shares. Edit % directly — the unallocated pool absorbs the difference."
            contentClassName="p-0"
            summary={<PctSummary value={foundersPctToday} label="of cap today" />}
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={splitEvenly}
                disabled={founders.length < 2}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Split evenly
              </Button>
            }
          >
            <DataGrid
              gridId="people-founders"
              columns={founderCols}
              rows={scenario.founders}
              onChange={setFounders}
              newRow={newFounder}
              addLabel="Add founder"
              empty="No founders yet."
            />
          </SectionCard>

          <SectionCard
            title="Option pool"
            description="Unallocated equity reserved for hires. Grants below draw it down."
            summary={<PctSummary value={poolPctToday} label="of cap today" />}
            action={
              <div className="flex items-center gap-2">
                <AskAgentButton
                  label="Refresh pool…"
                  busy={asking === "pool-refresh"}
                  onClick={() => askAgent("pool-refresh")}
                />
                <Badge variant={unallocatedFinalShares >= 0 ? "outline" : "destructive"}>
                  {unallocatedFinalShares >= 0 ? "Pool balanced" : "Over-allocated"}
                </Badge>
              </div>
            }
          >
            <LeverNumber
              label="Unallocated pool shares"
              hint={`${pct(poolPctToday)} of the cap today`}
              value={scenario.initialPoolShares}
              step={100000}
              onChange={(v) => update({ initialPoolShares: v })}
            />

            <Separator className="my-3" />

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between text-xs font-medium text-muted-foreground">
                <span>Pool health · at exit</span>
                <span className="tabular-nums normal-case text-foreground">
                  {unallocatedFinalShares < 0 ? (
                    <>
                      {fmtShares(grantedFinalShares)} granted /{" "}
                      <span className="text-destructive">{fmtShares(-unallocatedFinalShares)} over</span>
                    </>
                  ) : (
                    <>
                      {fmtShares(grantedFinalShares)} granted / {fmtShares(unallocatedFinalShares)} free
                    </>
                  )}
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-md bg-muted">
                <button
                  type="button"
                  onClick={focusGrants}
                  aria-label="Jump to equity packages"
                  className="h-full cursor-pointer outline-none transition-opacity hover:opacity-80 focus-visible:ring-1 focus-visible:ring-ring"
                  style={{ width: `${grantedFrac * 100}%`, backgroundColor: GRANTED_COLOR }}
                  title={`Granted · ${fmtShares(grantedFinalShares)} — adjust packages`}
                />
                <div
                  className="h-full"
                  style={{ width: `${(1 - grantedFrac) * 100}%`, backgroundColor: FREE_COLOR }}
                  title={`Unallocated · ${fmtShares(Math.max(0, unallocatedFinalShares))}`}
                />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={focusGrants}
                  className="flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: GRANTED_COLOR }} />
                  Granted {pct(grantedFrac, 0)}
                  <span className="underline underline-offset-2">
                    {unallocatedFinalShares < 0 ? "trim a grant" : "edit"}
                  </span>
                </button>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: FREE_COLOR }} />
                  Unallocated {pct(1 - grantedFrac, 0)}
                </span>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Equity packages"
            description="Grants struck before a priced round. Cliff timing and strike live in row details."
            contentClassName="p-0"
            className="scroll-mt-6"
            id={grantsAnchorId}
            open={grantsOpen}
            onOpenChange={setGrantsOpen}
            summary={<PctSummary value={grantedPct} label="granted" />}
            action={
              <AskAgentButton
                label="Draft grant ladder…"
                busy={asking === "grant-ladder"}
                onClick={() => askAgent("grant-ladder")}
              />
            }
          >
            {roundOptions.length === 0 ? (
              <p className="px-5 pt-1 pb-3 text-xs text-muted-foreground">
                <Link href="/round/setup" className="underline underline-offset-2 hover:text-foreground">
                  Add a priced round in Setup
                </Link>{" "}
                to time grants. SAFE-only is fine to model.
              </p>
            ) : null}
            <DataGrid
              gridId="people-grants"
              columns={grantCols}
              rows={scenario.grants}
              onChange={setGrants}
              newRow={newGrant}
              addLabel="Add equity package"
              empty="No equity packages yet."
            />
            {detailIndex != null && scenario.grants[detailIndex] ? (
              <Sheet open onOpenChange={(o) => !o && setDetailIndex(null)}>
                <SheetContent className="w-full gap-0 sm:max-w-md">
                  <SheetHeader>
                    <SheetTitle>{scenario.grants[detailIndex].role}</SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-6">
                    {(() => {
                      const row = scenario.grants[detailIndex];
                      const patch = (next: Grant) => patchGrant(detailIndex, next);
                      return (
                        <div className="flex flex-col gap-4 pt-2">
                          <DetailField label="Vesting (years)">
                            <Input
                              type="number"
                              inputMode="decimal"
                              step={1}
                              value={Number.isFinite(row.vestingYears) ? row.vestingYears : ""}
                              onChange={(e) =>
                                patch({ ...row, vestingYears: e.target.value === "" ? 0 : Number(e.target.value) })
                              }
                              className="h-9 tabular-nums"
                            />
                          </DetailField>
                          <DetailField label="Cliff (months)">
                            <Input
                              type="number"
                              inputMode="decimal"
                              step={1}
                              value={Number.isFinite(row.cliffMonths) ? row.cliffMonths : ""}
                              onChange={(e) =>
                                patch({ ...row, cliffMonths: e.target.value === "" ? 0 : Number(e.target.value) })
                              }
                              className="h-9 tabular-nums"
                            />
                          </DetailField>
                          <DetailField label="Strike price ($)">
                            <Input
                              type="number"
                              inputMode="decimal"
                              step={0.01}
                              value={row.strike == null ? "" : row.strike}
                              onChange={(e) =>
                                patch({ ...row, strike: e.target.value === "" ? null : Number(e.target.value) })
                              }
                              className="h-9 tabular-nums"
                            />
                          </DetailField>
                        </div>
                      );
                    })()}
                  </div>
                </SheetContent>
              </Sheet>
            ) : null}
          </SectionCard>
        </div>

        {/* RIGHT — readout */}
        <aside className="flex min-w-0 flex-col gap-3 @4xl/panel:sticky @4xl/panel:top-6 @4xl/panel:self-start">
          {/* Live cap-table: every founder %, pool, and grant edit re-flows these
              two bars, tying the "% today" editors to the "final" StatCards below. */}
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Allocation today</span>
              <StageBar holders={model.holders} stage={0} className="h-6" />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Allocation at {finalLabel}</span>
              <StageBar holders={model.holders} stage={finalIdx} className="h-6" />
              <StageLegend holders={model.holders} stage={finalIdx} className="mt-1" />
            </div>
          </div>

          {askNote ? (
            <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              {askNote}
            </p>
          ) : null}

          <StatCard
            label="Founder % final"
            value={pct(model.founder.founderPctFinal)}
            sub="Lead founder, fully diluted"
            accent
          />
          <StatCard
            label="Team % final"
            value={pct(model.founder.teamPctFinal)}
            sub={`Co-founders ${pct(model.founder.cofounderPctFinal)}`}
          />
          <StatCard
            label="Granted ESOP %"
            value={pct(esopFinalPct)}
            sub={`${fmtShares(grantedFinalShares)} options`}
          />
          <StatCard
            label="Unallocated pool %"
            value={pct(poolFinalPct)}
            sub={`${fmtShares(Math.max(0, unallocatedFinalShares))} reserved`}
          />
        </aside>
      </div>
    </>
  );
}

/** Quiet ghost affordance that hands a generative equity task to the local agent. */
function AskAgentButton({
  label,
  busy,
  onClick,
}: {
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onClick}
      disabled={busy}
      className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      title="Ask your local agent to draft this — review it in Approvals"
    >
      <Sparkles className="size-3.5" />
      {busy ? "Asking…" : label}
    </Button>
  );
}

function DetailField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
