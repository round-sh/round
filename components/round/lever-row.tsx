"use client";

import * as React from "react";

import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { usdCompact } from "@/lib/format";
import { niceCeil } from "@/lib/round/select";
import { cn } from "@/lib/utils";

/** Generic lever layout: label (+ hint) on the left, live value on the right, control below. */
export function LeverRow({
  label,
  hint,
  value,
  children,
}: {
  label: string;
  hint?: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-sm text-foreground">{label}</span>
          {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </div>
        {value != null ? (
          <span className="text-sm font-medium tabular-nums text-foreground">{value}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export function LeverSlider({
  label,
  hint,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format: (value: number) => string;
}) {
  return (
    <LeverRow label={label} hint={hint} value={format(value)}>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0])}
      />
    </LeverRow>
  );
}

export function LeverNumber({
  label,
  hint,
  value,
  onChange,
  step = 1,
  prefix,
  suffix,
  className,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  return (
    <LeverRow label={label} hint={hint}>
      <div className="flex items-center gap-2">
        {prefix ? <span className="text-sm text-muted-foreground">{prefix}</span> : null}
        <Input
          type="number"
          inputMode="decimal"
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
          className={cn("h-9 tabular-nums", className)}
        />
        {suffix ? <span className="text-sm text-muted-foreground">{suffix}</span> : null}
      </div>
    </LeverRow>
  );
}

/**
 * Dollar-amount lever: slider for sweeping, number input for precision. The
 * slider ceiling only ratchets up (to a nice round figure covering the typed
 * value and the caller's context via `minMax`), never down mid-session, so the
 * rail stays stable while dragging.
 */
export function LeverAmount({
  label,
  hint,
  value,
  onChange,
  step = 50_000,
  minMax = 5_000_000,
  prefix = "$",
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  /** Floor for the slider ceiling — pass the largest contextual amount the rail should cover. */
  minMax?: number;
  prefix?: string;
}) {
  const [max, setMax] = React.useState(() => niceCeil(Math.max(minMax, value)));
  // Ratchet during render (not an effect): grow the rail when the value or
  // context outruns it, never shrink it mid-session.
  const needed = niceCeil(Math.max(minMax, value));
  if (needed > max) setMax(needed);

  return (
    <LeverRow label={label} hint={hint} value={usdCompact(value)}>
      <Slider
        value={[Math.min(value, max)]}
        min={0}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0])}
      />
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{prefix}</span>
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) =>
            onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))
          }
          className="h-9 tabular-nums"
        />
      </div>
    </LeverRow>
  );
}

export function LeverToggle({
  label,
  hint,
  value,
  onChange,
  options = ["Yes", "No"],
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  options?: [string, string];
}) {
  return (
    <LeverRow label={label} hint={hint}>
      <div className="inline-flex w-fit rounded-md border p-0.5">
        {([true, false] as const).map((v, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onChange(v)}
            className={cn(
              "rounded px-3 py-1 text-xs font-medium transition-colors",
              value === v
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {options[i]}
          </button>
        ))}
      </div>
    </LeverRow>
  );
}
