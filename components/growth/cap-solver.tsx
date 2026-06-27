"use client";

import * as React from "react";
import { motion } from "motion/react";

import { Input } from "@/components/ui/input";
import { riseVariants, transition } from "@/lib/motion";
import { usd, usdCompact } from "@/lib/format";
import {
  DRIVER_RAILS,
  sensitivity,
  solveForCap,
  type DriverKey,
  type RevenueContext,
} from "@/lib/round/revenue-projection";
import type { RevenueConfig } from "@/lib/round/types";
import { cn } from "@/lib/utils";

const BAND_LABEL: Record<string, string> = {
  conservative: "conservative",
  base: "base",
  aggressive: "aggressive",
};

/** Format a driver value for display, honoring its unit. */
function fmtDriver(key: DriverKey, value: number): string {
  const rail = DRIVER_RAILS[key];
  if (rail.unit === "pct") return `${(value * 100).toFixed(1)}%`;
  if (rail.unit === "money") return usdCompact(value);
  return value.toFixed(1);
}

/**
 * Ambition in, required-truth out. The founder names a cap; the solver back-
 * solves the ARR and the driver levels needed — each stamped against its
 * benchmark rail so it can't manufacture a fantasy cap. Driver chips apply the
 * assumption to the live model. Sensitivity shows which lever matters most.
 */
export function CapSolver({
  config,
  context,
  onApplyDriver,
}: {
  config: RevenueConfig;
  context: RevenueContext;
  onApplyDriver: (key: DriverKey, value: number) => void;
}) {
  const [target, setTarget] = React.useState<number>(() => context.roundCap ?? 60_000_000);

  const solution = React.useMemo(() => solveForCap(config, context, target), [config, context, target]);
  const bars = React.useMemo(() => sensitivity(config), [config]);
  const maxDelta = Math.max(1, ...bars.map((b) => Math.abs(b.deltaMonths)));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-foreground">I want to raise at a</span>
        <div className="flex items-center gap-1.5">
          <span className="text-sm text-muted-foreground">$</span>
          <Input
            type="number"
            inputMode="decimal"
            step={5_000_000}
            value={Number.isFinite(target) ? target : ""}
            onChange={(e) => setTarget(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
            className="h-9 w-40 tabular-nums"
          />
        </div>
        <span className="text-sm text-foreground">cap.</span>
      </div>

      <motion.div
        key={`${target}-${solution.reachedByBand}-${solution.narrative}`}
        variants={riseVariants}
        initial="hidden"
        animate="visible"
        transition={transition.enter}
        className="rounded-xl border bg-card px-4 py-3.5"
      >
        {solution.narrative ? (
          // Pre-seed / seed: priced on team & market, not an ARR multiple.
          <>
            <p className="text-sm text-foreground">
              A <span className="font-medium tabular-nums">{usd(Math.round(target))}</span> cap is a{" "}
              <span className="font-medium">{solution.impliedStageLabel}</span> valuation — at that stage rounds are
              priced on team, market, and early traction, <span className="font-medium">not</span> an ARR multiple.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Typical {solution.impliedStageLabel} companies have{" "}
              <span className="tabular-nums">
                {usdCompact(solution.typicalArrAtStage.low)}–{usdCompact(solution.typicalArrAtStage.high)}
              </span>{" "}
              ARR (many pre-revenue). For reference, that cap pencils to ~
              <span className="tabular-nums">{usdCompact(solution.requiredArr)} ARR</span> at {solution.impliedStageLabel}{" "}
              multiples — but don&apos;t anchor the raise on it.
            </p>
          </>
        ) : (
          // Revenue-scaled stage: ARR genuinely drives the valuation here.
          <>
            <p className="text-sm text-foreground">
              A <span className="font-medium tabular-nums">{usd(Math.round(target))}</span> cap is a{" "}
              <span className="font-medium">{solution.impliedStageLabel}</span> valuation — about{" "}
              <span className="font-medium tabular-nums">{usdCompact(solution.requiredArr)} ARR</span>
              {solution.reachedByBand && solution.quarterReached != null ? (
                <>
                  {" "}
                  — your <span className="font-medium">{BAND_LABEL[solution.reachedByBand]}</span> band reaches it by{" "}
                  <span className="font-medium tabular-nums">Q{solution.quarterReached}</span>.
                </>
              ) : (
                <> — no band reaches it within your {config.horizonMonths}-month horizon. Soften the cap or strengthen the plan.</>
              )}
            </p>

            {solution.everyLeverAtEdge ? (
              <p className="mt-2 text-xs text-destructive">
                Achievable, but every lever sits past best-in-class — a hard story to defend.
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              {solution.drivers.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => onApplyDriver(d.key, d.value)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors hover:bg-muted",
                    d.exceedsBestInClass ? "border-destructive/50 text-destructive" : "border-border text-foreground",
                  )}
                  title="Apply this assumption to your model"
                >
                  {DRIVER_RAILS[d.key].label}: {fmtDriver(d.key, d.value)}
                  {d.exceedsBestInClass ? " ·  stretch" : ""}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Tap a lever to apply it to your model.</p>
          </>
        )}
      </motion.div>

      {/* Sensitivity — which lever moves the milestone most. */}
      {bars.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            Biggest levers on {usdCompact(config.milestones[0] ?? 1_000_000)} ARR
          </p>
          {bars.slice(0, 5).map((b) => (
            <div key={b.key} className="flex items-center gap-3">
              <span className="w-44 shrink-0 truncate text-xs text-foreground">{b.label}</span>
              <div className="flex h-2 flex-1 items-center">
                <div
                  className="h-2 rounded-full bg-primary/70"
                  style={{ width: `${(Math.abs(b.deltaMonths) / maxDelta) * 100}%` }}
                />
              </div>
              <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {b.deltaMonths > 0 ? `−${b.deltaMonths.toFixed(0)} mo` : b.deltaMonths < 0 ? `+${Math.abs(b.deltaMonths).toFixed(0)} mo` : "—"}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Months the first milestone pulls in when you improve each lever ~10%.
          </p>
        </div>
      ) : null}
    </div>
  );
}
