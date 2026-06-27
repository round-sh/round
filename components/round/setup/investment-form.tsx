"use client";

import * as React from "react";

import { InvestorCombobox, type InvestorOption } from "@/components/round/setup/investor-combobox";
import { Segmented } from "@/components/round/setup/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { runModel } from "@/lib/round/engine";
import type { EditableScenario } from "@/lib/round/serialize";
import { nextLocalId } from "@/lib/round/serialize";
import type {
  Instrument,
  Investment,
  InvestmentStatus,
  Round,
} from "@/lib/round/types";
import { pct, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

const CAP_PRESETS = [8_000_000, 10_000_000, 12_000_000, 15_000_000, 20_000_000];

const SAFE_INSTRUMENTS: { value: Instrument; label: string }[] = [
  { value: "safe_post", label: "SAFE (post)" },
  { value: "safe_pre", label: "SAFE (pre)" },
];

const STATUS_OPTIONS: { value: InvestmentStatus; label: string }[] = [
  { value: "planned", label: "Planned" },
  { value: "committed", label: "Committed" },
  { value: "paid", label: "Paid" },
];

/** Gross return multiple: one decimal under 10×, whole numbers above. */
function fmtMultiple(x: number): string {
  return `${x >= 10 ? Math.round(x) : Number(x.toFixed(1))}×`;
}

function defaultInvestment(round: Round, existing: Investment[]): Investment {
  const safe = round.kind === "safe";
  return {
    id: nextLocalId(existing),
    roundId: round.id,
    investor: "",
    investorId: null,
    amount: 0,
    instrument: safe ? "safe_post" : "equity",
    valuationCap: safe ? 12_000_000 : null,
    discount: 0,
    status: "planned",
  };
}

/** A labeled money input — $ prefix, comma formatting when idle. */
function MoneyField({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const [focused, setFocused] = React.useState(false);
  const [text, setText] = React.useState("");
  const display = focused ? text : value ? value.toLocaleString("en-US") : "";
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-1.5">
        <span className="text-sm text-muted-foreground">$</span>
        <Input
          inputMode="decimal"
          value={display}
          onFocus={() => {
            setFocused(true);
            setText(value ? String(value) : "");
          }}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(/[^0-9.]/g, ""));
            onChange(Number.isFinite(n) ? n : 0);
          }}
          onBlur={() => setFocused(false)}
          className="tabular-nums"
        />
      </div>
    </Field>
  );
}

function PercentField({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const [focused, setFocused] = React.useState(false);
  const [text, setText] = React.useState("");
  const display = focused ? text : value ? String(Number((value * 100).toFixed(2))) : "";
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-1.5">
        <Input
          inputMode="decimal"
          value={display}
          onFocus={() => {
            setFocused(true);
            setText(value ? String(Number((value * 100).toFixed(2))) : "");
          }}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(/[^0-9.]/g, ""));
            onChange(Number.isFinite(n) ? n / 100 : 0);
          }}
          onBlur={() => setFocused(false)}
          className="tabular-nums"
        />
        <span className="text-sm text-muted-foreground">%</span>
      </div>
    </Field>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-foreground">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function InvestmentForm({
  open,
  onOpenChange,
  round,
  scenario,
  investorOptions,
  initial,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  round: Round;
  scenario: EditableScenario;
  investorOptions: InvestorOption[];
  initial: Investment | null; // null = add mode
  onSave: (inv: Investment) => void;
}) {
  // Seeded once per mount; the parent passes a changing `key` to remount (and
  // thus re-seed) each time the form is opened for add/edit.
  const [draft, setDraft] = React.useState<Investment>(() => initial ?? defaultInvestment(round, scenario.investments));

  const isSafe = draft.instrument === "safe_post" || draft.instrument === "safe_pre";
  const update = (patch: Partial<Investment>) => setDraft((d) => ({ ...d, ...patch }));

  const valid = draft.investor.trim().length > 0 && draft.amount > 0 && (!isSafe || (draft.valuationCap ?? 0) > 0);

  // Live consequence: merge the draft into the scenario and read its holder's
  // final % and exit return (gross proceeds + multiple at the current exit val).
  const preview = React.useMemo(() => {
    const investments = scenario.investments.some((i) => i.id === draft.id)
      ? scenario.investments.map((i) => (i.id === draft.id ? draft : i))
      : [...scenario.investments, draft];
    const m = runModel({ ...scenario, investments });
    const idx = m.holders.findIndex((h) => h.investmentId === draft.id);
    const holder = idx >= 0 ? m.holders[idx] : undefined;
    const finalPct = holder?.pct[holder.pct.length - 1] ?? 0;
    // Returns are index-aligned with holders; reuse the engine's exit waterfall.
    const ret = idx >= 0 ? m.returns[idx] : undefined;
    const exitValue = ret?.gross ?? finalPct * scenario.exitValuation;
    const multiple = ret?.moic ?? null;

    const firstPricedPost = scenario.rounds.find((r) => r.kind === "priced")?.postMoneyVal ?? null;
    let buysPct = 0;
    let buysLabel = "";
    if (isSafe && (draft.valuationCap ?? 0) > 0) {
      const cap = draft.valuationCap!;
      const conv = firstPricedPost ? Math.min(cap, firstPricedPost) : cap;
      buysPct = draft.amount / conv;
      buysLabel = `${usdCompact(draft.amount)} at ${usdCompact(cap)} cap = ${pct(buysPct)}`;
    } else if (!isSafe && (round.postMoneyVal ?? 0) > 0) {
      buysPct = draft.amount / round.postMoneyVal!;
      buysLabel = `${usdCompact(draft.amount)} of ${usdCompact(round.postMoneyVal!)} post = ${pct(buysPct)}`;
    }
    return { finalPct, buysLabel, exitValue, multiple };
  }, [scenario, draft, isSafe, round.postMoneyVal]);

  const submit = () => {
    if (!valid) return;
    onSave({ ...draft, investor: draft.investor.trim() });
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{initial ? "Edit investment" : `Add to ${round.name}`}</SheetTitle>
          <SheetDescription>
            {isSafe ? "A capped SAFE that converts at the next priced round." : "Priced equity buys shares at this round."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
          <Field label="Investor" hint="Search your CRM to link this check, or type a new name.">
            <InvestorCombobox
              autoFocus
              value={draft.investor}
              investorId={draft.investorId ?? null}
              options={investorOptions}
              onChange={(next) => update(next)}
            />
          </Field>

          {round.kind === "safe" ? (
            <Field label="Instrument">
              <Segmented options={SAFE_INSTRUMENTS} value={draft.instrument} onChange={(v) => update({ instrument: v })} />
            </Field>
          ) : null}

          <MoneyField label="Amount" value={draft.amount} onChange={(v) => update({ amount: v })} />

          <Field
            label="Status"
            hint="Planned checks model dilution but don't count toward filling the round."
          >
            <Segmented
              options={STATUS_OPTIONS}
              value={draft.status ?? "planned"}
              onChange={(v) => update({ status: v })}
            />
          </Field>

          {isSafe ? (
            <>
              <div className="flex flex-col gap-1.5">
                <MoneyField label="Valuation cap" value={draft.valuationCap ?? 0} onChange={(v) => update({ valuationCap: v })} />
                <div className="flex flex-wrap gap-1.5">
                  {CAP_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => update({ valuationCap: c })}
                      className={cn(
                        "rounded-md border px-2 py-0.5 text-xs font-medium transition-colors",
                        draft.valuationCap === c ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {usdCompact(c)}
                    </button>
                  ))}
                </div>
              </div>
              <PercentField label="Discount" hint="Discount to the next priced round price." value={draft.discount ?? 0} onChange={(v) => update({ discount: v })} />
            </>
          ) : round.postMoneyVal ? (
            <p className="text-xs text-muted-foreground">
              Priced at this round&apos;s {usdCompact(round.postMoneyVal)} post-money.
            </p>
          ) : null}

          {/* Live consequence */}
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">What this buys</p>
            {preview.buysLabel ? (
              <p className="mt-1 text-sm tabular-nums text-foreground">{preview.buysLabel}</p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Enter an amount{isSafe ? " and cap" : ""}.</p>
            )}
            <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">≈ {pct(preview.finalPct)} at exit (fully diluted)</p>
            {preview.finalPct > 0 ? (
              <p className="mt-1 text-sm tabular-nums text-foreground">
                ≈ {usdCompact(preview.exitValue)} at a {usdCompact(scenario.exitValuation)} exit
                {preview.multiple ? <span className="text-muted-foreground"> · {fmtMultiple(preview.multiple)} on {usdCompact(draft.amount)}</span> : null}
              </p>
            ) : null}
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid}>
            {initial ? "Save" : "Add investment"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
