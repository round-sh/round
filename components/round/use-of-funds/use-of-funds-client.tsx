"use client";

import * as React from "react";
import { Area, AreaChart, CartesianGrid, Line, ReferenceLine, XAxis, YAxis } from "recharts";

import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { LeverNumber } from "@/components/round/lever-row";
import { useRound } from "@/components/round/round-provider";
import { ProposedMoves, type SpendProposal } from "@/components/round/use-of-funds/proposed-moves";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { DataGrid, type GridColumn } from "@/components/ui/data-grid";
import { months, pct, usd, usdCompact } from "@/lib/format";
import { CATEGORY_OPTIONS, DEFAULT_BURDEN_PCT, TEAM_CATEGORY, categoryColor } from "@/lib/round/constants";
import { runwayVerdict } from "@/lib/round/runway-verdict";
import { isTeamSpend, spendMonthly, spendMonthlyBase, spendWithCategory } from "@/lib/round/select";
import type { CategoryRollup, SpendItem } from "@/lib/round/types";

// Chart series read accent/semantic CSS tokens (lime brand maps through --chart-*)
// rather than hardcoded hex, so the user's accent picker drives the burn-down too.
const chartConfig = {
  remaining: { label: "Cash remaining", color: "var(--chart-1)" },
  cumulative: { label: "Spent", color: "var(--chart-2)" },
} satisfies ChartConfig;

export type ProposalAction = (id: number) => Promise<{ ok: boolean; error?: string }>;

export function UseOfFundsClient({
  proposals,
  onApprove,
  onDismiss,
}: {
  proposals: SpendProposal[];
  onApprove: ProposalAction;
  onDismiss: ProposalAction;
}) {
  const { scenario, model, update, setSpend } = useRound();
  const { budget, raisedCash, monthlyBurn, categories, schedule } = model.useOfFunds;

  const following = scenario.budgetFollowsRaise;

  // One honest verdict — when cash runs out, whether the budget clears a year,
  // and the two levers to fix a shortfall. Header strip, the Verdict band, and
  // any agent impact line all read this so the math can't drift.
  const verdict = React.useMemo(() => runwayVerdict(model.useOfFunds), [model.useOfFunds]);
  const lowRunway = verdict.tone === "short";
  const runwayMonths = verdict.months;
  const zeroCash = verdict.zeroCashDate;

  // Split the single spend list into the two grids; merge back on change.
  // Membership is the category (kind is derived from it), so re-categorizing a
  // row moves it between the grids in both directions.
  const allSpend = scenario.spend;
  const hiring = React.useMemo(() => allSpend.filter(isTeamSpend), [allSpend]);
  const opex = React.useMemo(() => allSpend.filter((r) => !isTeamSpend(r)), [allSpend]);

  // Replace one section's rows wholesale while preserving the other section's
  // rows + order. Normalizes each row so kind always matches its category.
  const commitSection = React.useCallback(
    (team: boolean, next: SpendItem[]) => {
      const normalized = next.map((r) => spendWithCategory(r, r.category));
      const others = allSpend.filter((r) => isTeamSpend(r) !== team);
      setSpend(team ? [...normalized, ...others] : [...others, ...normalized]);
    },
    [allSpend, setSpend],
  );

  const burnPct = React.useCallback(
    (m: number) => (monthlyBurn > 0 ? m / monthlyBurn : 0),
    [monthlyBurn],
  );

  // Subtotals straight off the line items (ties to header monthlyBurn).
  const hiringMonthly = React.useMemo(() => hiring.reduce((a, r) => a + spendMonthly(r), 0), [hiring]);
  const hiringBase = React.useMemo(() => hiring.reduce((a, r) => a + spendMonthlyBase(r), 0), [hiring]);
  const hiringBurden = hiringMonthly - hiringBase;
  const opexMonthly = React.useMemo(() => opex.reduce((a, r) => a + spendMonthly(r), 0), [opex]);

  // --- Team (headcount) columns ---
  const teamCols: GridColumn<SpendItem>[] = React.useMemo(
    () => [
      {
        id: "label",
        header: "Role",
        kind: "text",
        get: (r) => r.label,
        set: (r, v) => ({ ...r, label: String(v) }),
      },
      {
        id: "category",
        header: "Category",
        width: 120,
        options: CATEGORY_OPTIONS,
        get: (r) => r.category,
        // Conversion preserves the monthly cost; the row moves to Operating costs.
        set: (r, v) => spendWithCategory(r, String(v)),
      },
      {
        id: "count",
        header: "Heads",
        kind: "number",
        align: "right",
        width: 70,
        get: (r) => r.count ?? 0,
        set: (r, v) => ({ ...r, count: Number(v) }),
      },
      {
        id: "salaryEach",
        header: "Base /yr",
        kind: "money",
        align: "right",
        width: 110,
        get: (r) => r.salaryEach ?? 0,
        set: (r, v) => ({ ...r, salaryEach: Number(v) }),
      },
      {
        id: "startMonth",
        header: "Start",
        kind: "number",
        align: "right",
        width: 70,
        get: (r) => r.startMonth ?? 1,
        set: (r, v) => ({ ...r, startMonth: Math.max(1, Math.round(Number(v) || 1)) }),
      },
      {
        id: "monthlyBase",
        header: "Base /mo",
        kind: "money",
        align: "right",
        width: 100,
        sortable: false,
        get: (r) => spendMonthlyBase(r),
      },
      {
        id: "burdenPct",
        header: "Burden %",
        kind: "percent",
        align: "right",
        width: 90,
        // Mirror billing: unset burden bills (and displays) the default.
        get: (r) => r.burdenPct ?? DEFAULT_BURDEN_PCT,
        set: (r, v) => ({ ...r, burdenPct: Math.max(0, Number(v)) }),
      },
      {
        id: "burdenCost",
        header: "Benefits + tax",
        kind: "money",
        align: "right",
        width: 115,
        sortable: false,
        get: (r) => spendMonthly(r) - spendMonthlyBase(r),
      },
      {
        id: "monthly",
        header: "Loaded /mo",
        kind: "money",
        align: "right",
        width: 110,
        sortable: false,
        get: (r) => spendMonthly(r),
      },
      {
        id: "pctBurn",
        header: "% burn",
        kind: "percent",
        align: "right",
        width: 80,
        sortable: false,
        get: (r) => burnPct(spendMonthly(r)),
      },
    ],
    [burnPct],
  );

  // --- Operating costs (opex) columns ---
  const opexCols: GridColumn<SpendItem>[] = React.useMemo(
    () => [
      {
        id: "label",
        header: "Line",
        kind: "text",
        get: (r) => r.label,
        set: (r, v) => ({ ...r, label: String(v) }),
      },
      {
        id: "category",
        header: "Category",
        width: 150,
        options: CATEGORY_OPTIONS,
        get: (r) => r.category,
        // Picking Headcount converts the line to a hire and moves it to Team.
        set: (r, v) => spendWithCategory(r, String(v)),
      },
      {
        id: "monthly",
        header: "Monthly",
        kind: "money",
        align: "right",
        width: 150,
        get: (r) => r.monthlyAmount ?? 0,
        set: (r, v) => ({ ...r, monthlyAmount: Number(v) }),
      },
      {
        id: "startMonth",
        header: "Start mo",
        kind: "number",
        align: "right",
        width: 100,
        get: (r) => r.startMonth ?? 1,
        set: (r, v) => ({ ...r, startMonth: Math.max(1, Math.round(Number(v) || 1)) }),
      },
      {
        id: "pctBurn",
        header: "% burn",
        kind: "percent",
        align: "right",
        width: 100,
        sortable: false,
        get: (r) => burnPct(spendMonthly(r)),
      },
    ],
    [burnPct],
  );

  // --- Where it goes — read-only category rollup ---
  const rollupCols: GridColumn<CategoryRollup>[] = React.useMemo(
    () => [
      {
        id: "category",
        header: "Category",
        get: (r) => r.category,
        cell: (r) => (
          <span className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: categoryColor(r.category) }}
            />
            {r.category}
          </span>
        ),
      },
      {
        id: "monthly",
        header: "Monthly",
        kind: "money",
        align: "right",
        width: 130,
        get: (r) => r.monthly,
      },
      {
        id: "pctOfBurn",
        header: "% burn",
        kind: "percent",
        align: "right",
        width: 100,
        get: (r) => r.pctOfBurn,
      },
      {
        id: "total",
        header: "Over runway",
        kind: "moneyCompact",
        align: "right",
        width: 130,
        get: (r) => r.total,
      },
    ],
    [],
  );

  // Seed a new hire from the team's reality: median current base salary
  // (fallback $120k) and the latest existing start month, so adding a row
  // matches the plan instead of a fixed guess.
  const newHire = React.useCallback((): SpendItem => {
    const salaries = hiring
      .map((r) => r.salaryEach ?? 0)
      .filter((s) => s > 0)
      .sort((a, b) => a - b);
    const median =
      salaries.length === 0
        ? 120_000
        : salaries.length % 2 === 1
          ? salaries[(salaries.length - 1) / 2]
          : (salaries[salaries.length / 2 - 1] + salaries[salaries.length / 2]) / 2;
    const startMonth = hiring.reduce((max, r) => Math.max(max, r.startMonth ?? 1), 1);
    return {
      label: "New role",
      category: TEAM_CATEGORY,
      kind: "headcount",
      count: 1,
      salaryEach: Math.round(median),
      burdenPct: DEFAULT_BURDEN_PCT,
      startMonth,
    };
  }, [hiring]);
  const newCost = React.useCallback(
    (): SpendItem => ({
      label: "New line",
      category: "Other",
      kind: "opex",
      monthlyAmount: 0,
    }),
    [],
  );

  const chartData = React.useMemo(
    () =>
      schedule.map((m) => ({
        month: m.month,
        cumulative: Math.round(m.cumulative),
        remaining: Math.round(m.remaining),
      })),
    [schedule],
  );

  // Where remaining cash hits zero, snapped to the schedule. Only marked when the
  // plotted curve actually crosses zero within the window — if the budget covers
  // the whole schedule, cash never runs out on this chart, so we draw no line
  // (a fallback to runwayMonths would label an "Out of cash" month off the curve).
  const zeroMonth = React.useMemo(() => {
    if (!(runwayMonths > 0) || !Number.isFinite(runwayMonths)) return null;
    return schedule.find((m) => m.remaining <= 0)?.month ?? null;
  }, [schedule, runwayMonths]);

  const rollupTotal = React.useMemo(
    () => categories.reduce((a, c) => a + c.total, 0),
    [categories],
  );

  return (
    <>
      {/* Header KPI strip — lead with the verdict. */}
      <div className="grid gap-3 @lg/panel:grid-cols-3">
        <StatCard
          label="Runway"
          accent={!lowRunway && verdict.tone === "covered"}
          className={lowRunway ? "border-destructive/60" : undefined}
          value={
            <span className={lowRunway ? "text-destructive" : undefined}>
              {months(runwayMonths)}
            </span>
          }
          sub={
            monthlyBurn > 0
              ? zeroCash
                ? `to ~${zeroCash} · ${lowRunway ? "under 12 mo" : "clears a year"}`
                : "Runway not bounded"
              : "Add a hire or cost to project runway."
          }
        />
        <StatCard
          label="Monthly burn"
          value={usd(Math.round(monthlyBurn))}
          sub={monthlyBurn > 0 ? `${usd(Math.round(monthlyBurn * 12))}/yr · fully loaded` : "Add a hire or cost to project runway."}
        />
        <StatCard
          label="Total budget"
          value={usd(Math.round(budget))}
          sub={
            following ? (
              <span className="flex items-center gap-2">
                {raisedCash > 0 ? "Following raise" : "No checks in the raise yet — add them on Setup"}
                <button
                  type="button"
                  onClick={() => update({ budgetFollowsRaise: false })}
                  className="underline underline-offset-2 transition-colors hover:text-foreground"
                >
                  Override
                </button>
              </span>
            ) : (
              <span className="flex items-center gap-2">
                {`Raised ${usd(Math.round(raisedCash))}`}
                <button
                  type="button"
                  onClick={() => update({ budgetFollowsRaise: true })}
                  className="underline underline-offset-2 transition-colors hover:text-foreground"
                >
                  Follow raise
                </button>
              </span>
            )
          }
        />
      </div>

      {/* Verdict band — the one honest runway sentence + the two levers to fix it. */}
      {monthlyBurn > 0 ? <VerdictBand verdict={verdict} /> : null}

      {!following ? (
        <div className="rounded-lg border bg-card">
          <LeverNumber
            label="Total budget"
            hint={`Override · raised ${usd(Math.round(raisedCash))}`}
            prefix="$"
            step={50_000}
            value={scenario.totalBudget}
            onChange={(v) => update({ totalBudget: v })}
            className="px-5"
          />
        </div>
      ) : null}

      {/* Agent-proposed hires / cuts — silent when nothing's pending. */}
      <ProposedMoves proposals={proposals} onApprove={onApprove} onDismiss={onDismiss} />

      <div className="flex flex-col gap-6">
        <SectionCard
          title="Team"
          description="Headcount drives burn. Fully loaded = heads × base salary ÷ 12 × (1 + burden %); burden is benefits + employer taxes."
          summary={<BurnTotal monthly={hiringMonthly} pctOfBurn={burnPct(hiringMonthly)} />}
          contentClassName="p-0"
        >
          <DataGrid
            gridId="uof-hiring"
            columns={teamCols}
            rows={hiring}
            onChange={(next) => commitSection(true, next)}
            newRow={newHire}
            addLabel="Add hire"
            empty="Add your first hire."
            initialSort={[{ id: "category", desc: false }]}
          />
          {hiring.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t bg-muted/30 px-5 py-2.5 text-sm">
              <span className="font-medium text-foreground">Payroll</span>
              <span className="tabular-nums text-muted-foreground">
                {usd(Math.round(hiringBase))} base + {usd(Math.round(hiringBurden))}{" "}
                benefits &amp; tax ={" "}
                <span className="font-medium text-foreground">
                  {usd(Math.round(hiringMonthly))}/mo
                </span>{" "}
                · {pct(burnPct(hiringMonthly), 0)} of burn
              </span>
            </div>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Operating costs"
          description="Compute, tools, legal, and everything that isn't payroll."
          summary={<BurnTotal monthly={opexMonthly} pctOfBurn={burnPct(opexMonthly)} />}
          contentClassName="p-0"
        >
          <DataGrid
            gridId="uof-opex"
            columns={opexCols}
            rows={opex}
            onChange={(next) => commitSection(false, next)}
            newRow={newCost}
            addLabel="Add cost"
            empty="Add your first cost."
          />
          <div className="flex items-center justify-between border-t bg-muted/30 px-5 py-2.5 text-sm">
            <span className="font-medium text-foreground">Total burn</span>
            <span className="font-medium tabular-nums text-foreground">
              {usd(Math.round(monthlyBurn))}/mo
            </span>
          </div>
        </SectionCard>

        <SectionCard
          title="Where it goes"
          description="Share of monthly burn by category, with the total over the runway."
          contentClassName="p-0"
        >
          {categories.length === 0 || monthlyBurn <= 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              Add a spend line to see the breakdown.
            </p>
          ) : (
            <div className="flex flex-col gap-4 p-5">
              <div className="flex h-3 w-full overflow-hidden rounded-full">
                {categories.map((c) => (
                  <div
                    key={c.category}
                    style={{
                      width: `${c.pctOfBurn * 100}%`,
                      backgroundColor: categoryColor(c.category),
                    }}
                    title={`${c.category} — ${pct(c.pctOfBurn, 0)}`}
                  />
                ))}
              </div>
              {/* Legend — make the unlabeled share bar legible at a glance. */}
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {categories.map((c) => (
                  <span key={c.category} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ backgroundColor: categoryColor(c.category) }}
                    />
                    {c.category}
                    <span className="tabular-nums text-foreground">{pct(c.pctOfBurn, 0)}</span>
                  </span>
                ))}
              </div>
              <DataGrid
                gridId="uof-rollup"
                columns={rollupCols}
                rows={categories}
                initialSort={[{ id: "monthly", desc: true }]}
              />
              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span className="font-medium">Total over runway</span>
                <span className="font-medium tabular-nums text-foreground">
                  {usd(Math.round(rollupTotal))}
                </span>
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Burn down"
          description="Cash remaining over the runway, with cumulative spend for context."
        >
          {chartData.length === 0 || monthlyBurn <= 0 ? (
            <p className="text-sm text-muted-foreground">
              Add a hire or cost to project runway.
            </p>
          ) : (
            <ChartContainer config={chartConfig} className="aspect-[16/7] w-full motion-safe:animate-[uof-reveal_400ms_var(--ease-out)_both]">
              <AreaChart
                data={chartData}
                margin={{ left: 4, right: 8, top: 8, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="fillRemain" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-remaining)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--color-remaining)" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="month"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  tickFormatter={(v) => `M${v}`}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  tickFormatter={(v) => usdCompact(Number(v))}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(_, payload) => {
                        const m = payload?.[0]?.payload?.month;
                        return m ? `Month ${m}` : "";
                      }}
                    />
                  }
                />
                <Area
                  dataKey="remaining"
                  type="monotone"
                  stroke="var(--color-remaining)"
                  fill="url(#fillRemain)"
                  strokeWidth={2}
                />
                <Line
                  dataKey="cumulative"
                  type="monotone"
                  stroke="var(--color-cumulative)"
                  strokeWidth={1}
                  dot={false}
                />
                {zeroMonth != null ? (
                  <ReferenceLine
                    x={zeroMonth}
                    stroke="var(--color-destructive)"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    label={{
                      value: `Out of cash · M${zeroMonth}`,
                      position: "insideTopRight",
                      fill: "var(--color-destructive)",
                      fontSize: 11,
                    }}
                  />
                ) : null}
              </AreaChart>
            </ChartContainer>
          )}
        </SectionCard>
      </div>
    </>
  );
}

/** The one honest runway sentence + the two levers, destructive only when short. */
function VerdictBand({ verdict }: { verdict: ReturnType<typeof runwayVerdict> }) {
  const short = verdict.tone === "short";
  const date = verdict.zeroCashDate ?? "—";

  return (
    <div
      className={`rounded-xl border bg-card px-5 py-3.5 ${
        short ? "border-destructive/50" : "border-border"
      }`}
    >
      {short ? (
        <p className="text-sm text-foreground">
          <span className="font-medium text-destructive">
            Short {usd(Math.round(verdict.raiseToClear))} for a 12-month plan
          </span>{" "}
          — raise {usd(Math.round(verdict.raiseToClear))} more or trim{" "}
          {usd(Math.round(verdict.cutPerMoToClear))}/mo to clear it. Cash to zero ~{date}.
        </p>
      ) : (
        <p className="text-sm text-foreground">
          <span className="font-medium">Covered to ~{date}</span> — {months(verdict.months)},{" "}
          +{usd(Math.round(verdict.gap))} cushion over a year.
        </p>
      )}
    </div>
  );
}

/** Running $/mo + % of burn shown in a collapsible spend card's header. */
function BurnTotal({ monthly, pctOfBurn }: { monthly: number; pctOfBurn: number }) {
  return (
    <div className="text-right">
      <div className="text-sm font-medium tabular-nums text-foreground">
        {usd(Math.round(monthly))}/mo
      </div>
      <div className="text-xs tabular-nums text-muted-foreground">{pct(pctOfBurn, 0)} of burn</div>
    </div>
  );
}
