"use client";

import { LeverNumber, LeverSlider } from "@/components/round/lever-row";
import { Button } from "@/components/ui/button";
import { usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

const PRESETS = [100_000_000, 250_000_000, 500_000_000, 1_000_000_000];

/**
 * One coherent control group for exit valuation: a coarse slider for big sweeps,
 * a precise number input to land a specific comp, and preset chips for the common
 * landmarks. All three write the same `exitValuation`.
 */
export function ExitValuationControl({
  value,
  onChange,
  years,
  onYearsChange,
}: {
  value: number;
  onChange: (value: number) => void;
  /** Years-to-exit on the active priced round; null when there's no priced round. */
  years: number | null;
  /** Write the horizon back to the priced round. Absent/no-op when none exists. */
  onYearsChange?: (years: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <LeverSlider
        label="Exit valuation"
        hint="Enterprise value at exit"
        value={value}
        min={0}
        max={2_000_000_000}
        step={10_000_000}
        onChange={onChange}
        format={usdCompact}
      />
      <LeverNumber
        label="Exact"
        hint="Type a specific comp"
        value={value}
        onChange={onChange}
        step={1_000_000}
        prefix="$"
        className="w-44"
      />
      <div className="flex flex-wrap gap-2 pb-1">
        {PRESETS.map((preset) => (
          <Button
            key={preset}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange(preset)}
            className={cn(
              "h-7 px-2.5 text-xs tabular-nums",
              value === preset && "border-primary bg-primary/5 text-primary",
            )}
          >
            {usdCompact(preset)}
          </Button>
        ))}
      </div>

      {/* Exit horizon — co-located with valuation so the time that drives IRR is
          tunable here, not buried in advanced columns. Hidden when no priced
          round exists (there's nothing for IRR to anchor to). */}
      {years != null && onYearsChange ? (
        <div className="border-t pt-1">
          <LeverSlider
            label="Exit horizon"
            hint="Years from this round to the exit"
            value={years}
            min={1}
            max={10}
            step={0.5}
            onChange={onYearsChange}
            format={(v) => `${v}y`}
          />
          <p className="-mt-1 pb-1 text-xs text-muted-foreground">
            IRR assumes you reach this exit in {years} years.
          </p>
        </div>
      ) : null}
    </div>
  );
}
