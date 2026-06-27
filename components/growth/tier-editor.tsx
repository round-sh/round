"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usd } from "@/lib/format";
import { nextLocalId } from "@/lib/round/serialize";
import { DRIVER_RAILS, defaultTier, isStretch, type DriverKey } from "@/lib/round/revenue-projection";
import type { DriverRange, PricingMode, RevenueConfig, RevenueTier } from "@/lib/round/types";
import { cn } from "@/lib/utils";

const DRIVER_ORDER: DriverKey[] = [
  "newAccountsPerMonth",
  "conversionPct",
  "monthlyGrowthPct",
  "annualNrrPct",
  "monthlyLogoChurnPct",
];

/** Shift a range additively so editing the base preserves the seeded spread. */
function shiftRange(r: DriverRange, newBase: number): DriverRange {
  const d = newBase - r.base;
  return { low: Math.max(0, r.low + d), base: Math.max(0, newBase), high: Math.max(newBase, r.high + d) };
}

/**
 * Unit-economics editor. Founders edit the central estimate (base) of each
 * driver; the conservative/aggressive ends shift with it, so the honest cone is
 * always present. Benchmark rails frame values as ambition (never error-red),
 * and provenance dots mark seeded vs. entered. Pricing mode, usage, margin, and
 * CAC are progressive — a single blended tier by default.
 */
export function TierEditor({
  revenue,
  onPatch,
}: {
  revenue: RevenueConfig;
  onPatch: (next: Partial<RevenueConfig>, editedPaths: string[]) => void;
}) {
  const isEdited = (path: string) => revenue.edited.includes(path);

  const setPricingMode = (mode: PricingMode) => onPatch({ pricingMode: mode }, ["pricingMode"]);

  const setAnchor = (field: "currentArr" | "currentCustomers" | "recurringStartMonth", value: number) =>
    onPatch({ anchor: { ...revenue.anchor, [field]: value } }, [`anchor.${field}`]);

  const sv = revenue.services ?? { backlog: 0, recognizeOverMonths: 12 };
  const setServices = (field: "backlog" | "paid" | "recognizeOverMonths" | "ongoingPerMonth", value: number) =>
    onPatch({ services: { ...sv, [field]: value } }, [`services.${field}`]);

  const patchTier = (id: number, patch: Partial<RevenueTier>, paths: string[]) =>
    onPatch({ tiers: revenue.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)) }, paths);

  const addTier = () => {
    const id = nextLocalId(revenue.tiers);
    onPatch({ tiers: [...revenue.tiers, defaultTier(id, "New tier")] }, []);
  };
  const removeTier = (id: number) =>
    onPatch({ tiers: revenue.tiers.filter((t) => t.id !== id) }, []);

  return (
    <div className="flex flex-col gap-6">
      {/* Pricing model + anchor */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Pricing model</span>
          <Tabs value={revenue.pricingMode} onValueChange={(v) => setPricingMode(v as PricingMode)}>
            <TabsList>
              <TabsTrigger value="seat">Seat</TabsTrigger>
              <TabsTrigger value="usage">Usage</TabsTrigger>
              <TabsTrigger value="hybrid">Hybrid</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="flex flex-wrap gap-4">
          <AnchorField
            label="Current recurring ARR"
            prefix="$"
            value={revenue.anchor.currentArr}
            edited={isEdited("anchor.currentArr")}
            onChange={(v) => setAnchor("currentArr", v)}
          />
          <AnchorField
            label="Current customers"
            value={revenue.anchor.currentCustomers}
            edited={isEdited("anchor.currentCustomers")}
            onChange={(v) => setAnchor("currentCustomers", v)}
          />
          <AnchorField
            label="Recurring starts (month)"
            value={revenue.anchor.recurringStartMonth ?? 1}
            edited={isEdited("anchor.recurringStartMonth")}
            onChange={(v) => setAnchor("recurringStartMonth", Math.max(1, Math.round(v)))}
          />
        </div>
      </div>

      {/* Services / contracted one-time revenue — recognized over a window, not ARR. */}
      <div className="rounded-xl border bg-card p-4">
        <p className="text-sm text-foreground">Services &amp; contracted revenue</p>
        <p className="text-xs text-muted-foreground">
          One-time / implementation revenue, recognized over a delivery window. Tracked separately — it drives cash
          and total revenue, but never the valuation (investors discount services).
        </p>
        <div className="mt-3 grid gap-x-8 gap-y-4 @lg/panel:grid-cols-2 @4xl/panel:grid-cols-4">
          <ScalarField
            label="Contracted backlog"
            prefix="$"
            value={sv.backlog}
            edited={isEdited("services.backlog")}
            onChange={(v) => setServices("backlog", v)}
          />
          <ScalarField
            label="Already paid"
            prefix="$"
            value={sv.paid ?? 0}
            edited={isEdited("services.paid")}
            onChange={(v) => setServices("paid", v)}
          />
          <ScalarField
            label="Recognize over (months)"
            value={sv.recognizeOverMonths}
            edited={isEdited("services.recognizeOverMonths")}
            onChange={(v) => setServices("recognizeOverMonths", Math.max(1, Math.round(v)))}
          />
          <ScalarField
            label="Ongoing services / mo"
            prefix="$"
            value={sv.ongoingPerMonth ?? 0}
            edited={isEdited("services.ongoingPerMonth")}
            onChange={(v) => setServices("ongoingPerMonth", v)}
          />
        </div>
      </div>

      {/* Tiers */}
      <div className="flex flex-col gap-4">
        {revenue.tiers.map((tier) => (
          <TierCard
            key={tier.id}
            tier={tier}
            mode={revenue.pricingMode}
            isEdited={isEdited}
            canRemove={revenue.tiers.length > 1}
            onName={(name) => patchTier(tier.id, { name }, [`tier.${tier.id}.name`])}
            onDriver={(key, base) =>
              patchTier(tier.id, { [key]: shiftRange(tier[key], base) }, [`tier.${tier.id}.${key}`])
            }
            onScalar={(field, value) => patchTier(tier.id, { [field]: value }, [`tier.${tier.id}.${field}`])}
            onRemove={() => removeTier(tier.id)}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={addTier}
        className="flex w-fit items-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-3.5" /> Add a customer tier
      </button>
    </div>
  );
}

function AnchorField({
  label,
  value,
  prefix,
  edited,
  onChange,
}: {
  label: string;
  value: number;
  prefix?: string;
  edited: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {label}
        <ProvenanceDot edited={edited} />
      </span>
      <div className="flex items-center gap-1.5">
        {prefix ? <span className="text-sm text-muted-foreground">{prefix}</span> : null}
        <Input
          type="number"
          inputMode="decimal"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
          className="h-9 w-32 tabular-nums"
        />
      </div>
    </div>
  );
}

function TierCard({
  tier,
  mode,
  isEdited,
  canRemove,
  onName,
  onDriver,
  onScalar,
  onRemove,
}: {
  tier: RevenueTier;
  mode: PricingMode;
  isEdited: (path: string) => boolean;
  canRemove: boolean;
  onName: (name: string) => void;
  onDriver: (key: DriverKey, base: number) => void;
  onScalar: (field: "acv" | "avgUnitsPerAccount" | "pricePerUnit" | "grossMarginPct" | "cac", value: number) => void;
  onRemove: () => void;
}) {
  const [advanced, setAdvanced] = React.useState(false);
  const usesUsage = mode === "usage" || mode === "hybrid";
  const usesSeat = mode === "seat" || mode === "hybrid";

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <Input
          value={tier.name}
          onChange={(e) => onName(e.target.value)}
          className="h-8 w-56 font-medium"
        />
        {canRemove ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove tier"
            className="text-muted-foreground transition-colors hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-x-8 gap-y-4 @lg/panel:grid-cols-2">
        {DRIVER_ORDER.map((key) => (
          <DriverField
            key={key}
            driverKey={key}
            value={tier[key].base}
            edited={isEdited(`tier.${tier.id}.${key}`)}
            onChange={(v) => onDriver(key, v)}
          />
        ))}
        {usesSeat ? (
          <ScalarField
            label="Annual contract value"
            prefix="$"
            value={tier.acv}
            edited={isEdited(`tier.${tier.id}.acv`)}
            onChange={(v) => onScalar("acv", v)}
          />
        ) : null}
      </div>

      {usesUsage || advanced ? (
        <div className="mt-4 grid gap-x-8 gap-y-4 border-t pt-4 @lg/panel:grid-cols-2">
          {usesUsage ? (
            <>
              <ScalarField
                label="Avg usage units / account / mo"
                value={tier.avgUnitsPerAccount ?? 0}
                edited={isEdited(`tier.${tier.id}.avgUnitsPerAccount`)}
                onChange={(v) => onScalar("avgUnitsPerAccount", v)}
              />
              <ScalarField
                label="Price per unit"
                prefix="$"
                value={tier.pricePerUnit ?? 0}
                edited={isEdited(`tier.${tier.id}.pricePerUnit`)}
                onChange={(v) => onScalar("pricePerUnit", v)}
              />
            </>
          ) : null}
          {advanced ? (
            <>
              <ScalarField
                label="Gross margin %"
                suffix="%"
                value={Math.round((tier.grossMarginPct ?? 0) * 100)}
                edited={isEdited(`tier.${tier.id}.grossMarginPct`)}
                onChange={(v) => onScalar("grossMarginPct", v / 100)}
              />
              <ScalarField
                label="CAC ($/account)"
                prefix="$"
                value={tier.cac ?? 0}
                edited={isEdited(`tier.${tier.id}.cac`)}
                onChange={(v) => onScalar("cac", v)}
              />
            </>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setAdvanced((v) => !v)}
        className="mt-3 text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
      >
        {advanced ? "Hide advanced" : "Advanced (margin, CAC)"}
      </button>
    </div>
  );
}

/** One driver input with a benchmark rail (ambition framing) + provenance. */
function DriverField({
  driverKey,
  value,
  edited,
  onChange,
}: {
  driverKey: DriverKey;
  value: number;
  edited: boolean;
  onChange: (value: number) => void;
}) {
  const rail = DRIVER_RAILS[driverKey];
  const isPct = rail.unit === "pct";
  const display = isPct ? value * 100 : value;
  const stretch = isStretch(driverKey, value);

  const railMax = Math.max(rail.bestInClass, rail.median, value) * 1.4 || 1;
  const pos = (v: number) => `${Math.min(100, Math.max(0, (v / railMax) * 100))}%`;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm text-foreground">
          {rail.label}
          <ProvenanceDot edited={edited} />
        </span>
        <div className="flex items-center gap-1">
          <Input
            type="number"
            inputMode="decimal"
            step={isPct ? 0.5 : 1}
            value={Number.isFinite(display) ? Number(display.toFixed(isPct ? 1 : 2)) : ""}
            onChange={(e) => {
              const raw = e.target.value === "" ? 0 : Number(e.target.value);
              onChange(isPct ? raw / 100 : raw);
            }}
            className={cn("h-8 w-20 tabular-nums", stretch && "border-primary/60 text-primary")}
          />
          {isPct ? <span className="text-xs text-muted-foreground">%</span> : null}
        </div>
      </div>
      {/* Benchmark rail: median + best-in-class ticks, current value as a dot. */}
      <div className="relative h-1.5 rounded-full bg-muted">
        <span className="absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-border" style={{ left: pos(rail.median) }} title="Median" />
        <span className="absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-foreground/40" style={{ left: pos(rail.bestInClass) }} title="Best-in-class" />
        <span
          className={cn("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", stretch ? "bg-primary" : "bg-foreground")}
          style={{ left: pos(value) }}
        />
      </div>
      {stretch ? (
        <span className="text-xs text-primary">Top-decile — defensible if you can point to why.</span>
      ) : null}
    </div>
  );
}

function ScalarField({
  label,
  value,
  prefix,
  suffix,
  edited,
  onChange,
}: {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  edited: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-sm text-foreground">
        {label}
        <ProvenanceDot edited={edited} />
      </span>
      <div className="flex items-center gap-1.5">
        {prefix ? <span className="text-sm text-muted-foreground">{prefix}</span> : null}
        <Input
          type="number"
          inputMode="decimal"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
          className="h-8 w-28 tabular-nums"
        />
        {suffix ? <span className="text-sm text-muted-foreground">{suffix}</span> : null}
      </div>
      {prefix === "$" && label.startsWith("Annual") ? (
        <span className="text-xs text-muted-foreground">{usd(Math.round(value))}/yr per account</span>
      ) : null}
    </div>
  );
}

/** seeded (muted) vs. entered (accent) — defuses fake precision. */
function ProvenanceDot({ edited }: { edited: boolean }) {
  return (
    <span
      className={cn("size-1.5 rounded-full", edited ? "bg-primary" : "bg-muted-foreground/40")}
      title={edited ? "Entered by you" : "Seeded benchmark — edit to make it yours"}
    />
  );
}
