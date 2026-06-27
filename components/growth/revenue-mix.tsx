"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { usdCompact } from "@/lib/format";

/**
 * Recurring vs. services revenue over time (monthly-equivalent revenue
 * recognized per period). Makes the services-now / recurring-later shape legible
 * and keeps the two streams visually distinct — services is not ARR.
 */
const chartConfig = {
  recurring: { label: "Recurring", color: "var(--chart-1)" },
  services: { label: "Services", color: "var(--chart-2)" },
} satisfies ChartConfig;

export interface RevenueMixDatum {
  label: string;
  recurring: number;
  services: number;
}

export function RevenueMix({ data }: { data: RevenueMixDatum[] }) {
  return (
    <ChartContainer config={chartConfig} className="aspect-[16/6] w-full">
      <AreaChart data={data} margin={{ left: 4, right: 12, top: 12, bottom: 4 }}>
        <defs>
          <linearGradient id="mixRecurring" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-recurring)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-recurring)" stopOpacity={0.04} />
          </linearGradient>
          <linearGradient id="mixServices" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-services)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-services)" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => usdCompact(Number(v))} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Area
          dataKey="services"
          type="monotone"
          stackId="rev"
          stroke="var(--color-services)"
          fill="url(#mixServices)"
          strokeWidth={1.5}
        />
        <Area
          dataKey="recurring"
          type="monotone"
          stackId="rev"
          stroke="var(--color-recurring)"
          fill="url(#mixRecurring)"
          strokeWidth={2}
        />
      </AreaChart>
    </ChartContainer>
  );
}
