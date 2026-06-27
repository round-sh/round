"use client";

import * as React from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usd, usdCompact } from "@/lib/format";
import type { BandKey } from "@/lib/round/types";
import type { MilestoneCrossing } from "@/lib/round/revenue-projection";
import { cn } from "@/lib/utils";

const BAND_META: { key: BandKey; label: string; tone: string }[] = [
  { key: "conservative", label: "Conservative", tone: "text-muted-foreground" },
  { key: "base", label: "Base", tone: "text-foreground" },
  { key: "aggressive", label: "Aggressive", tone: "text-primary" },
];

/** "Q3" relative to today, or "—" when the band never reaches it in-horizon. */
function crossLabel(c: { month: number | null; quarter: number | null }): string {
  return c.quarter == null ? "—" : `Q${c.quarter}`;
}

/**
 * The decision artifact: $1M → $5M as rungs (highest on top). Each rung shows
 * WHEN each confidence band crosses it (relative quarter) and the implied cap
 * that ARR supports. A visual ladder, not a grid — with a "table" escape hatch
 * for the CFO / export.
 */
export function MilestoneLadder({ milestones }: { milestones: MilestoneCrossing[] }) {
  const [asTable, setAsTable] = React.useState(false);
  const rungs = [...milestones].sort((a, b) => b.arr - a.arr); // highest on top

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
        >
          {asTable ? "View as ladder" : "View as table"}
        </button>
      </div>

      {asTable ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Milestone</TableHead>
              {BAND_META.map((b) => (
                <TableHead key={b.key}>{b.label}</TableHead>
              ))}
              <TableHead className="text-right">Implied cap</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rungs.map((m) => (
              <TableRow key={m.arr}>
                <TableCell className="font-medium tabular-nums">{usdCompact(m.arr)} ARR</TableCell>
                {BAND_META.map((b) => (
                  <TableCell key={b.key} className={cn("tabular-nums", b.tone)}>
                    {crossLabel(m.byBand[b.key])}
                  </TableCell>
                ))}
                <TableCell className="text-right tabular-nums text-foreground">
                  {usdCompact(m.impliedValuation.mid)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="flex flex-col gap-2.5">
          {rungs.map((m) => (
            <div
              key={m.arr}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3"
            >
              <div className="min-w-24">
                <p className="text-lg font-normal tabular-nums text-foreground">{usdCompact(m.arr)}</p>
                <p className="text-xs text-muted-foreground">ARR milestone</p>
              </div>

              <div className="flex flex-1 flex-wrap gap-x-6 gap-y-1">
                {BAND_META.map((b) => (
                  <div key={b.key} className="flex flex-col">
                    <span className="text-xs text-muted-foreground">{b.label}</span>
                    <span className={cn("text-sm font-medium tabular-nums", b.tone)}>
                      {crossLabel(m.byBand[b.key])}
                    </span>
                  </div>
                ))}
              </div>

              <div className="text-right">
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {usd(Math.round(m.impliedValuation.mid))}
                </p>
                <p className="text-xs text-muted-foreground">
                  {m.stageLabel} cap · {usdCompact(m.impliedValuation.low)}–{usdCompact(m.impliedValuation.high)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Quarters are relative to today. Implied cap = milestone ARR × the multiple of the stage that ARR
        implies (a $5M-ARR company is valued at Series B multiples, not your current round&apos;s) — the same
        benchmarks the Round studio uses.
      </p>
    </div>
  );
}
