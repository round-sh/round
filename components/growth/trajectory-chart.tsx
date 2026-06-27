"use client";

import { Area, ComposedChart, CartesianGrid, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { usd, usdCompact } from "@/lib/format";

/**
 * Path to the goal, in calendar time. Past: your logged actuals (solid line).
 * Future: the forecast as a STACK — your existing book at the bottom, new
 * business piling on top — so you watch the plan build toward the goal. The top
 * of the stack is the trajectory. A Today divider, the goal line + aim point,
 * the shortfall as a bracket at the deadline, and a marker where you cross.
 */
const chartConfig = {
  existing: { label: "Existing book", color: "var(--chart-2)" },
  newBiz: { label: "New business", color: "var(--chart-1)" },
  actual: { label: "Actuals", color: "var(--chart-1)" },
} satisfies ChartConfig;

export interface TrajectoryDatum {
  label: string; // calendar, e.g. "Jul '26"
  actual?: number; // historical → now (solid line)
  existing?: number; // forecast stack bottom (now → end)
  newBiz?: number; // forecast stack top
  low?: number; // ribbon (total)
  high?: number;
}

export function TrajectoryChart({
  data,
  target,
  nowLabel,
  goalLabel,
  forecastAtGoal,
  crossLabel,
  goalStageLabel,
  showRange,
}: {
  data: TrajectoryDatum[];
  target: number;
  nowLabel: string;
  goalLabel: string;
  forecastAtGoal: number;
  crossLabel: string | null;
  goalStageLabel: string;
  showRange?: boolean;
}) {
  const short = forecastAtGoal < target;

  return (
    <ChartContainer config={chartConfig} className="aspect-[16/7] w-full motion-safe:animate-[uof-reveal_400ms_var(--ease-out)_both]">
      <ComposedChart data={data} margin={{ left: 4, right: 16, top: 16, bottom: 4 }}>
        <defs>
          <linearGradient id="trajExisting" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-existing)" stopOpacity={0.5} />
            <stop offset="100%" stopColor="var(--color-existing)" stopOpacity={0.1} />
          </linearGradient>
          <linearGradient id="trajNew" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-newBiz)" stopOpacity={0.55} />
            <stop offset="100%" stopColor="var(--color-newBiz)" stopOpacity={0.12} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
        <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => usdCompact(Number(v))} domain={[0, (max: number) => Math.max(max, target * 1.1)]} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(value, name) => (
                <span className="flex w-full justify-between gap-3">
                  <span className="text-muted-foreground">{name === "actual" ? "Actual" : name === "existing" ? "Existing" : "New business"}</span>
                  <span className="font-medium tabular-nums text-foreground">{usd(Math.round(Number(value)))}</span>
                </span>
              )}
            />
          }
        />

        {/* Goal line. */}
        <ReferenceLine y={target} stroke="var(--foreground)" strokeOpacity={0.55} strokeDasharray="5 4" label={{ value: `Goal ${usdCompact(target)} · ${goalStageLabel}`, position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 11 }} />

        {/* Today divider + the deadline (where the shortfall bracket sits). */}
        <ReferenceLine x={nowLabel} stroke="var(--border)" strokeWidth={1.5} label={{ value: "Today", position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 11 }} />
        <ReferenceLine x={goalLabel} stroke="var(--foreground)" strokeOpacity={0.25} strokeDasharray="2 3" label={{ value: goalLabel, position: "insideBottomRight", fill: "var(--muted-foreground)", fontSize: 10 }} />

        {/* Shortfall bracket at the deadline (forecast top → goal). */}
        {short ? (
          <ReferenceLine
            segment={[
              { x: goalLabel, y: forecastAtGoal },
              { x: goalLabel, y: target },
            ]}
            stroke="var(--color-destructive)"
            strokeWidth={2}
            label={{ value: `${usdCompact(target - forecastAtGoal)} short`, position: "right", fill: "var(--color-destructive)", fontSize: 11 }}
          />
        ) : null}

        {/* Forecast stack: existing book (bottom, quiet) + new business (top, bold). Top edge = trajectory. */}
        <Area dataKey="existing" type="monotone" stackId="fc" stroke="var(--color-existing)" strokeOpacity={0.6} fill="url(#trajExisting)" strokeWidth={0.75} connectNulls isAnimationActive={false} />
        <Area dataKey="newBiz" type="monotone" stackId="fc" stroke="var(--color-newBiz)" fill="url(#trajNew)" strokeWidth={2.75} connectNulls isAnimationActive={false} />

        {showRange ? (
          <>
            <Line dataKey="low" type="monotone" stroke="var(--color-newBiz)" strokeWidth={1} strokeDasharray="2 3" strokeOpacity={0.4} dot={false} connectNulls />
            <Line dataKey="high" type="monotone" stroke="var(--color-newBiz)" strokeWidth={1} strokeDasharray="2 3" strokeOpacity={0.4} dot={false} connectNulls />
          </>
        ) : null}

        {/* Actuals (solid) up to today. */}
        <Line dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2.75} dot={{ r: 2.5 }} connectNulls={false} />

        {/* Where the forecast reaches the goal. */}
        {crossLabel ? <ReferenceDot x={crossLabel} y={target} r={5} fill="var(--color-newBiz)" stroke="var(--background)" strokeWidth={2} /> : null}
      </ComposedChart>
    </ChartContainer>
  );
}
