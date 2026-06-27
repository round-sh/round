"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, Line, XAxis, YAxis } from "recharts";
import { Info } from "lucide-react";

import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { LeverRow, LeverSlider } from "@/components/round/lever-row";
import { NumberFlash } from "@/components/round/returns/number-flash";
import { useRound } from "@/components/round/round-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BENCHMARKS_AS_OF,
  BENCHMARK_SOURCES,
  IPO_ARR_BAR,
  SEGMENT_LABEL,
  STAGE_LABEL,
  STAGE_ORDER,
  STANCE_LABEL,
  type ExitStance,
  type RevenueSegment,
} from "@/lib/round/benchmarks";
import {
  exitRevenueTarget,
  stageRevenueLadder,
  type RealismKey,
  type RealismVerdict,
} from "@/lib/round/revenue";
import { multiple, pct, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

// Series read the accent/semantic CSS tokens (lime brand maps through --chart-*)
// so the user's accent picker drives this chart like the burn-down.
const chartConfig = {
  needed: { label: "ARR needed", color: "var(--chart-1)" },
  typical: { label: "Typical at stage", color: "var(--chart-2)" },
} satisfies ChartConfig;

/** Badge tone per realism verdict — primary when in line, warm when ambitious, red when aggressive. */
const VERDICT_BADGE: Record<RealismKey, { variant: "default" | "secondary" | "outline" | "destructive"; className?: string }> = {
  comfortable: { variant: "secondary" },
  inline: { variant: "default" },
  ambitious: { variant: "outline", className: "border-amber-500/40 text-amber-600 dark:text-amber-500" },
  aggressive: { variant: "destructive" },
};

function VerdictBadge({ verdict }: { verdict: RealismVerdict }) {
  const tone = VERDICT_BADGE[verdict.key];
  return (
    <Badge variant={tone.variant} className={tone.className} title={verdict.note}>
      {verdict.label}
    </Badge>
  );
}

/** An ARR range, mid emphasized — the standard way this page renders a band. */
function ArrBand({ low, mid, high, flash }: { low: number; mid: number; high: number; flash?: boolean }) {
  return (
    <span className="tabular-nums">
      {flash ? (
        <NumberFlash flashKey={Math.round(mid)} className="font-medium text-foreground">
          {usdCompact(mid)}
        </NumberFlash>
      ) : (
        <span className="font-medium text-foreground">{usdCompact(mid)}</span>
      )}
      <span className="text-muted-foreground"> · {usdCompact(low)}–{usdCompact(high)}</span>
    </span>
  );
}

/** Inline segmented control for the small fixed choice sets (segment, stance). */
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex w-fit rounded-md border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded px-3 py-1 text-xs font-medium transition-colors",
            value === o.value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function RevenueClient() {
  const { scenario, update } = useRound();

  const ladder = React.useMemo(() => stageRevenueLadder(scenario), [scenario]);
  const exit = React.useMemo(() => exitRevenueTarget(scenario), [scenario]);

  // Chart: implied ARR (bars) vs the empirical typical-ARR (line) at each priced
  // round, with the exit as the final category (no typical band there).
  const chartData = React.useMemo(
    () => [
      ...ladder.map((r) => ({ name: r.stageLabel, needed: r.impliedArr.mid, typical: r.typicalArr.mid })),
      { name: "Exit", needed: exit.impliedArr.mid, typical: null as number | null },
    ],
    [ladder, exit],
  );

  const segmentOptions: { value: RevenueSegment; label: string }[] = [
    { value: "ai_native", label: SEGMENT_LABEL.ai_native },
    { value: "saas", label: SEGMENT_LABEL.saas },
  ];
  const stanceOptions: { value: ExitStance; label: string }[] = [
    { value: "conservative", label: STANCE_LABEL.conservative },
    { value: "base", label: STANCE_LABEL.base },
    { value: "optimistic", label: STANCE_LABEL.optimistic },
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
        <StatCard
          label="ARR needed at exit"
          accent
          sub={`${usdCompact(exit.impliedArr.low)}–${usdCompact(exit.impliedArr.high)} range`}
          value={
            <span aria-live="polite">
              <NumberFlash flashKey={Math.round(exit.impliedArr.mid)}>{usdCompact(exit.impliedArr.mid)}</NumberFlash>
            </span>
          }
        />
        <StatCard label="Exit valuation" value={usdCompact(scenario.exitValuation)} />
        <StatCard
          label="Exit multiple"
          value={multiple(exit.multiple.mid)}
          sub={`${SEGMENT_LABEL[scenario.revenueSegment]} · ${STANCE_LABEL[scenario.multipleStance]}`}
        />
        <StatCard
          label="IPO bar (context)"
          value={`${usdCompact(IPO_ARR_BAR.low)}–${usdCompact(IPO_ARR_BAR.high)}`}
          sub="ARR companies reach before IPO today"
        />
      </div>

      <SectionCard
        title="Benchmark basis"
        description="Which multiples back the ARR math — and how aggressive the exit assumption is."
        defaultOpen
        summary={
          <div className="text-right">
            <div className="text-sm font-medium tabular-nums text-foreground">
              {SEGMENT_LABEL[scenario.revenueSegment]} · {multiple(exit.multiple.mid)}
            </div>
            <div className="text-xs tabular-nums text-muted-foreground">exit multiple</div>
          </div>
        }
      >
        <LeverRow label="Segment" hint="Which revenue-multiple track to read">
          <Segmented value={scenario.revenueSegment} options={segmentOptions} onChange={(v) => update({ revenueSegment: v })} />
        </LeverRow>
        <LeverRow label="Exit stance" hint="Conservative ≈ equal-weighted median · Optimistic ≈ top-quartile winners">
          <Segmented value={scenario.multipleStance} options={stanceOptions} onChange={(v) => update({ multipleStance: v })} />
        </LeverRow>
        <LeverSlider
          label="Growth at exit"
          hint="YoY revenue growth assumed at exit — flexes the multiple (~+1× per 10 pts over 40%)"
          value={scenario.growthAtExit}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => update({ growthAtExit: v })}
          format={(v) => pct(v, 0)}
        />
        <p className="-mt-1 text-xs text-muted-foreground">
          Exit multiple flexes to {multiple(exit.multiple.mid)} ({exit.growthAdjustment >= 0 ? "+" : ""}
          {exit.growthAdjustment.toFixed(1)}× vs the {STANCE_LABEL[scenario.multipleStance].toLowerCase()} base of {multiple(exit.baseMultiple.mid)}).
        </p>
      </SectionCard>

      <SectionCard
        title="ARR ladder"
        description="The revenue you'd need to support each modeled valuation, stage by stage."
        defaultOpen
        summary={
          <div className="text-right">
            <div className="text-sm font-medium tabular-nums text-foreground">{ladder.length}</div>
            <div className="text-xs tabular-nums text-muted-foreground">priced rounds</div>
          </div>
        }
        contentClassName="p-0"
      >
        {ladder.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">
            No priced rounds yet. Add a priced round with a post-money on Setup to see its ARR target.
          </p>
        ) : (
          <div className="divide-y">
            {ladder.map((row) => (
              <div key={row.roundId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium text-foreground">{row.roundName}</span>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Select
                      value={row.stage}
                      onValueChange={(stage) =>
                        update({
                          rounds: scenario.rounds.map((r) =>
                            r.id === row.roundId ? { ...r, stage: stage as typeof row.stage } : r,
                          ),
                        })
                      }
                    >
                      <SelectTrigger className="h-6 w-auto gap-1 border-0 bg-transparent px-1 text-xs text-muted-foreground shadow-none hover:text-foreground focus:ring-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STAGE_ORDER.map((s) => (
                          <SelectItem key={s} value={s}>
                            {STAGE_LABEL[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {row.inferred ? <span className="text-muted-foreground/60">(inferred)</span> : null}
                    <span>· {usdCompact(row.postMoney)} post · {multiple(row.multiple.mid)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right text-sm">
                    <ArrBand low={row.impliedArr.low} mid={row.impliedArr.mid} high={row.impliedArr.high} flash />
                    <div className="text-xs tabular-nums text-muted-foreground">
                      typical {usdCompact(row.typicalArr.low)}–{usdCompact(row.typicalArr.high)}
                    </div>
                  </div>
                  <VerdictBadge verdict={row.verdict} />
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {ladder.length > 0 ? (
        <SectionCard title="ARR vs typical, by stage" description="Where your modeled raise sits against the ARR companies actually have at each stage.">
          <ChartContainer config={chartConfig} className="aspect-[16/7] w-full">
            <BarChart data={chartData} margin={{ left: 4, right: 4, top: 8 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} className="text-xs" />
              <YAxis tickFormatter={(v) => usdCompact(Number(v))} tickLine={false} axisLine={false} width={52} className="text-xs" />
              <ChartTooltip
                content={<ChartTooltipContent formatter={(value) => (value == null ? "—" : usdCompact(Number(value)))} />}
              />
              <Bar dataKey="needed" fill="var(--color-needed)" radius={[4, 4, 0, 0]} />
              <Line dataKey="typical" stroke="var(--color-typical)" strokeWidth={2} dot={{ r: 3 }} connectNulls />
            </BarChart>
          </ChartContainer>
        </SectionCard>
      ) : null}

      <div className="flex items-center justify-between gap-3 px-1 text-xs text-muted-foreground">
        <span>Benchmarks as of {BENCHMARKS_AS_OF} · estimates that move every quarter.</span>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-muted-foreground">
              <Info className="size-3.5" />
              Sources
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80">
            <p className="mb-2 text-sm font-medium text-foreground">Benchmark sources</p>
            <ul className="flex flex-col gap-1.5">
              {BENCHMARK_SOURCES.map((s) => (
                <li key={s.label} className="flex items-baseline justify-between gap-3 text-xs">
                  <a href={s.url} target="_blank" rel="noreferrer" className="text-foreground underline-offset-2 hover:underline">
                    {s.label}
                  </a>
                  <span className="shrink-0 text-muted-foreground">{s.date}</span>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </div>
    </>
  );
}
