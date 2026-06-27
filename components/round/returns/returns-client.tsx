"use client";

import * as React from "react";

import { InvestorChip } from "@/components/investors/investor-chip";
import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import { LeverNumber, LeverSlider, LeverToggle } from "@/components/round/lever-row";
import { ExitValuationControl } from "@/components/round/returns/exit-valuation";
import { AgentExitProposal, type ExitProposal } from "@/components/round/returns/agent-exit-proposal";
import { NumberFlash } from "@/components/round/returns/number-flash";
import { DataGrid, type GridColumn } from "@/components/ui/data-grid";
import { Button } from "@/components/ui/button";
import { useRound } from "@/components/round/round-provider";
import { runModel } from "@/lib/round/engine";
import { raisingRoundId } from "@/lib/round/select";
import { resolveCrmInvestorId, type CrmInvestorRef } from "@/lib/round/link";
import type { ReturnRow, RoundModel } from "@/lib/round/types";
import { multiple, pct, usd, usdCompact } from "@/lib/format";

/** A deduction subsection: levers on the left, a running $ + % subtotal on the right. */
function DeductionGroup({
  label,
  subtotal,
  subPct,
  pctLabel,
  children,
}: {
  label: string;
  subtotal: number;
  subPct: number;
  pctLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b py-1 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3 pt-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          <span className="font-medium text-foreground">−{usd(subtotal)}</span> · {pct(subPct)} {pctLabel}
        </span>
      </div>
      {children}
    </div>
  );
}

export function ReturnsClient({
  crmInvestors,
  proposal,
  onApprove,
  onDismiss,
}: {
  crmInvestors: CrmInvestorRef[];
  /** A pending agent exit-assumption proposal, or null when none is queued. */
  proposal: ExitProposal | null;
  onApprove: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: (id: number) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { scenario, model, update } = useRound();
  const [advanced, setAdvanced] = React.useState(false);
  const [openInvestorId, setOpenInvestorId] = React.useState<number | null>(null);

  const { returns, returnsTotal } = model;

  // Which payout rows belong to a real CRM investor (vs a placeholder name):
  // ReturnRow.key → holder → source investment → explicit link or name match.
  // Stores the matched CRM ref so the row can render an avatar chip + open the sheet.
  const crmByRowKey = React.useMemo(() => {
    const byId = new Map(crmInvestors.map((c) => [c.id, c]));
    const map = new Map<string, CrmInvestorRef>();
    for (const h of model.holders) {
      if (h.kind !== "investor" || h.investmentId == null) continue;
      const inv = scenario.investments.find((i) => i.id === h.investmentId);
      if (!inv) continue;
      const crmId = resolveCrmInvestorId(inv, crmInvestors);
      const ref = crmId != null ? byId.get(crmId) : undefined;
      if (ref) map.set(h.key, ref);
    }
    return map;
  }, [model.holders, scenario.investments, crmInvestors]);

  const founderRows = React.useMemo(
    () => returns.filter((r) => r.kind === "founder"),
    [returns],
  );
  const founderNet = React.useMemo(
    () => founderRows.reduce((sum, r) => sum + r.net, 0),
    [founderRows],
  );

  // Name the hero number when a single founder owns it; otherwise stay generic.
  const soleFounderName = founderRows.length === 1 ? founderRows[0].label : null;

  // The priced round whose horizon drives IRR: the live raise round if it's
  // priced, else the last priced round. yearsToExit is written here and back to
  // the engine; null when there's no priced round (nothing for IRR to anchor to).
  const horizonRound = React.useMemo(() => {
    const priced = scenario.rounds
      .filter((r) => r.kind === "priced")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    if (priced.length === 0) return null;
    const liveId = raisingRoundId(scenario.rounds, scenario.investments);
    return priced.find((r) => r.id === liveId) ?? priced[priced.length - 1];
  }, [scenario.rounds, scenario.investments]);
  const horizonYears = horizonRound?.yearsToExit ?? (horizonRound ? 5.5 : null);

  const setHorizonYears = React.useCallback(
    (years: number) => {
      if (!horizonRound) return; // no-op when there's no priced round to anchor IRR
      const rounds = scenario.rounds.map((r) =>
        r.id === horizonRound.id ? { ...r, yearsToExit: years } : r,
      );
      update({ rounds });
    },
    [horizonRound, scenario.rounds, update],
  );

  // Downside / base / upside band: re-run the engine at 0.5× / 1× / 2× the
  // current exit, reading each scenario's founder net cash. Memoized on the
  // scenario identity + exit so the three extra runModel calls don't re-fire on
  // unrelated renders (mirrors RoundProvider's identity-keyed model cache).
  const outcomeBand = React.useMemo(() => {
    const founderNetAt = (m: RoundModel) =>
      m.returns.filter((r) => r.kind === "founder").reduce((s, r) => s + r.net, 0);
    const at = (factor: number) =>
      factor === 1
        ? founderNet
        : founderNetAt(runModel({ ...scenario, exitValuation: scenario.exitValuation * factor }));
    return { down: at(0.5), base: at(1), up: at(2) };
  }, [scenario, founderNet]);

  // Deduction subtotals (live) for the collapsible card header + per-group totals.
  // Denominate everything against gross sale proceeds so the percentages add up.
  const gross = returnsTotal.gross || 1;
  const ofGross = (amount: number) => amount / gross;
  const totalDeductions = returnsTotal.debt + returnsTotal.fees + returnsTotal.tax;

  const columns = React.useMemo<GridColumn<ReturnRow>[]>(() => {
    const base: GridColumn<ReturnRow>[] = [
      {
        id: "label",
        header: "Holder",
        get: (r) => r.label,
        cell: (r) => {
          const crm = crmByRowKey.get(r.key);
          if (crm == null)
            return <span className="font-medium text-foreground">{r.label}</span>;
          // A linked CRM investor — render the shared chip; click opens the sheet.
          return (
            <InvestorChip
              name={r.label}
              logoSrc={crm.logoSrc}
              onClick={() => setOpenInvestorId(crm.id)}
            />
          );
        },
      },
      {
        id: "round",
        header: "Round",
        get: (r) => r.roundName ?? "",
        cell: (r) => r.roundName ?? "—",
      },
      {
        id: "invested",
        header: "Invested",
        align: "right",
        get: (r) => r.invested,
        cell: (r) => (r.invested == null ? "—" : usd(r.invested)),
      },
      {
        id: "finalPct",
        header: "Final %",
        align: "right",
        get: (r) => r.finalPct,
        cell: (r) => pct(r.finalPct),
      },
    ];

    const advGrossFees: GridColumn<ReturnRow>[] = [
      {
        id: "gross",
        header: "Gross",
        align: "right",
        get: (r) => r.gross,
        cell: (r) => usdCompact(r.gross),
      },
      {
        id: "fees",
        header: "Fees",
        align: "right",
        get: (r) => r.fees,
        cell: (r) => usd(r.fees),
      },
      {
        id: "debt",
        header: "Debt",
        align: "right",
        get: (r) => r.debt,
        cell: (r) => usd(r.debt),
      },
      {
        id: "tax",
        header: "Tax",
        align: "right",
        get: (r) => r.tax,
        cell: (r) => usd(r.tax),
      },
    ];

    const net: GridColumn<ReturnRow>[] = [
      {
        id: "net",
        header: "Net cash",
        align: "right",
        get: (r) => r.net,
        cell: (r) => (
          <NumberFlash flashKey={Math.round(r.net)} className="font-medium tabular-nums text-foreground">
            {usd(r.net)}
          </NumberFlash>
        ),
      },
    ];

    const advIrr: GridColumn<ReturnRow>[] = [
      {
        id: "irr",
        header: "IRR",
        align: "right",
        get: (r) => r.irr,
        cell: (r) => (r.irr == null ? "—" : pct(r.irr)),
      },
      {
        id: "moic",
        header: "MOIC",
        align: "right",
        get: (r) => r.moic,
        cell: (r) => multiple(r.moic),
      },
    ];

    const netMoic: GridColumn<ReturnRow>[] = [
      {
        id: "netMoic",
        header: "Net MOIC",
        align: "right",
        get: (r) => r.netMoic,
        cell: (r) => multiple(r.netMoic),
      },
    ];

    // Net cash + Net MOIC stay pinned as the final two columns so the eye never
    // loses them when advanced columns appear in the middle.
    return advanced
      ? [...base, ...advGrossFees, ...advIrr, ...net, ...netMoic]
      : [...base, ...net, ...netMoic];
  }, [advanced, crmByRowKey]);

  return (
    <>
      <AgentExitProposal proposal={proposal} onApprove={onApprove} onDismiss={onDismiss} />

      <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
        <StatCard
          label="Founder net cash"
          accent
          sub={
            soleFounderName
              ? `After debt, fees & tax · ${soleFounderName}`
              : "After debt, fees & tax"
          }
          value={
            // Key the value on the rounded number so it remounts and tweens
            // (fade + accent flash) whenever a lever moves the headline.
            <span aria-live="polite">
              <NumberFlash flashKey={Math.round(founderNet)}>{usd(founderNet)}</NumberFlash>
            </span>
          }
        />
        <StatCard label="Net to cap table" value={usd(returnsTotal.net)} />
        <StatCard label="Total tax" value={usd(returnsTotal.tax)} />
        <StatCard label="Exit valuation" value={usdCompact(scenario.exitValuation)} />
      </div>

      {/* Outcome band — read the headline as a range, not a point. Three quiet
          figures (downside / base / upside) at 0.5× / 1× / 2× the current exit. */}
      <div className="grid grid-cols-3 divide-x rounded-lg border bg-card">
        {([
          { label: "Downside", sub: "0.5× exit", value: outcomeBand.down },
          { label: "Base case", sub: "1× exit", value: outcomeBand.base },
          { label: "Upside", sub: "2× exit", value: outcomeBand.up },
        ] as const).map((b) => (
          <div key={b.label} className="flex flex-col gap-0.5 px-4 py-3">
            <span className="text-xs font-medium text-muted-foreground">{b.label}</span>
            <span className="text-base font-normal tabular-nums text-foreground">{usd(b.value)}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{b.sub}</span>
          </div>
        ))}
      </div>

      <SectionCard
        title="Exit"
        description="Set the exit and see every payout reconcile."
        summary={
          <div className="text-right">
            <div className="text-sm font-medium tabular-nums text-foreground">
              {usdCompact(scenario.exitValuation)}
            </div>
            <div className="text-xs tabular-nums text-muted-foreground">exit valuation</div>
          </div>
        }
      >
        <ExitValuationControl
          value={scenario.exitValuation}
          onChange={(v) => update({ exitValuation: v })}
          years={horizonYears}
          onYearsChange={horizonRound ? setHorizonYears : undefined}
        />
      </SectionCard>

      <SectionCard
        title="Deductions"
        description="What comes out before cash hits anyone's pocket."
        summary={
          <div className="text-right">
            <div className="text-sm font-medium tabular-nums text-foreground">
              −{usd(totalDeductions)}
            </div>
            <div className="text-xs tabular-nums text-muted-foreground">
              {pct(ofGross(totalDeductions))} of sale
            </div>
          </div>
        }
        contentClassName="px-5 pt-0 pb-2"
      >
            <DeductionGroup
              label="Debt"
              subtotal={returnsTotal.debt}
              subPct={ofGross(returnsTotal.debt)}
              pctLabel="of sale"
            >
              <LeverNumber
                label="Debt repaid at exit"
                hint="Senior debt paid off before equity — fixed amount"
                value={scenario.debtPayoff}
                step={1_000_000}
                prefix="$"
                onChange={(v) => update({ debtPayoff: v })}
              />
              <LeverSlider
                label="Debt (% of exit)"
                hint="Same debt, expressed against the sale price"
                value={scenario.exitValuation > 0 ? scenario.debtPayoff / scenario.exitValuation : 0}
                min={0}
                max={0.5}
                step={0.01}
                onChange={(v) => update({ debtPayoff: v * scenario.exitValuation })}
                format={(v) => `${pct(v)} · ${usdCompact(v * scenario.exitValuation)}`}
              />
            </DeductionGroup>

            <DeductionGroup
              label="Fees"
              subtotal={returnsTotal.fees}
              subPct={ofGross(returnsTotal.fees)}
              pctLabel="of sale"
            >
              <LeverSlider
                label="Transaction fees"
                hint="Banker / legal fees on gross proceeds"
                value={scenario.txnFeePct}
                min={0}
                max={0.1}
                step={0.005}
                onChange={(v) => update({ txnFeePct: v })}
                format={(v) => `${pct(v)} · ${usdCompact(v * gross)}`}
              />
              <LeverSlider
                label="Service / advisory fees"
                hint="Escrow, advisory, M&A success fees on gross proceeds"
                value={scenario.serviceFeePct}
                min={0}
                max={0.1}
                step={0.005}
                onChange={(v) => update({ serviceFeePct: v })}
                format={(v) => `${pct(v)} · ${usdCompact(v * gross)}`}
              />
            </DeductionGroup>

            <DeductionGroup
              label="Tax"
              subtotal={returnsTotal.tax}
              subPct={ofGross(returnsTotal.tax)}
              pctLabel="of sale"
            >
              <LeverSlider
                label="Capital gains tax"
                hint="Statutory rate, applied to each holder's taxable gain"
                value={scenario.capGainsTaxPct}
                min={0}
                max={0.5}
                step={0.01}
                onChange={(v) => update({ capGainsTaxPct: v })}
                format={(v) => pct(v)}
              />
              <LeverToggle
                label="QSBS eligible"
                hint="§1202 exclusion — wipes out gain up to the per-holder cap"
                value={scenario.applyQsbs}
                onChange={(v) => update({ applyQsbs: v })}
                options={["On", "Off"]}
              />
              {scenario.applyQsbs ? (
                <LeverNumber
                  label="QSBS cap per holder"
                  hint="Per-holder gain exclusion (greater of this or 10× basis)"
                  value={scenario.qsbsCapPerHolder}
                  step={1_000_000}
                  prefix="$"
                  onChange={(v) => update({ qsbsCapPerHolder: v })}
                />
              ) : null}

              {/* Statutory → effective bridge: why the headline % differs from the slider. */}
              <div className="mb-2 mt-1 flex flex-col gap-1 rounded-md bg-muted/40 px-3 py-2 text-xs tabular-nums">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">
                    Tax at statutory {pct(scenario.capGainsTaxPct)} (no QSBS)
                  </span>
                  <span className="text-foreground">−{usd(returnsTotal.tax + returnsTotal.qsbsSaved)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">QSBS exclusion adds back</span>
                  <span className={returnsTotal.qsbsSaved > 0 ? "font-medium text-primary" : "text-muted-foreground"}>
                    {scenario.applyQsbs ? `+${usd(returnsTotal.qsbsSaved)}` : "Off"}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-t pt-1">
                  <span className="font-medium text-foreground">Tax actually owed</span>
                  <span className="font-medium text-foreground">
                    −{usd(returnsTotal.tax)} · {pct(ofGross(returnsTotal.tax))} of sale
                  </span>
                </div>
              </div>
            </DeductionGroup>
      </SectionCard>

      <SectionCard
        title="Payouts"
        description="Net cash to every holder at this exit."
        summary={
          <div className="text-right">
            <div className="text-sm font-medium tabular-nums text-primary">
              {usd(returnsTotal.net)}
            </div>
            <div className="text-xs tabular-nums text-muted-foreground">net to cap table</div>
          </div>
        }
        action={
          <Button
            type="button"
            variant={advanced ? "default" : "outline"}
            size="sm"
            onClick={() => setAdvanced((v) => !v)}
          >
            {advanced ? "Hide advanced" : "Advanced"}
          </Button>
        }
        contentClassName="p-0"
      >
          <DataGrid
            gridId="returns-payouts"
            columns={columns}
            rows={returns}
            initialSort={[{ id: "net", desc: true }]}
            rowClassName={(r) => (r.kind === "founder" ? "bg-primary/5" : undefined)}
          />
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t px-5 py-3 text-sm tabular-nums">
          <span className="text-muted-foreground">
            Gross <span className="font-medium text-foreground">{usd(returnsTotal.gross)}</span>
          </span>
          <span className="text-muted-foreground">−</span>
          <span className="text-muted-foreground">
            Debt <span className="font-medium text-foreground">{usd(returnsTotal.debt)}</span>
          </span>
          <span className="text-muted-foreground">−</span>
          <span className="text-muted-foreground">
            Fees <span className="font-medium text-foreground">{usd(returnsTotal.fees)}</span>
          </span>
          <span className="text-muted-foreground">−</span>
          <span className="text-muted-foreground">
            Tax <span className="font-medium text-foreground">{usd(returnsTotal.tax)}</span>
          </span>
          <span className="text-muted-foreground">=</span>
          <span className="font-semibold text-primary">
            Net{" "}
            <NumberFlash flashKey={Math.round(returnsTotal.net)} className="tabular-nums">
              {usd(returnsTotal.net)}
            </NumberFlash>
          </span>
          </div>
      </SectionCard>

      {/* Detail for a payout row that's a real CRM investor (not a placeholder). */}
      <InvestorSheet
        key={openInvestorId ?? "sheet-none"}
        investorId={openInvestorId}
        onOpenChange={(open) => {
          if (!open) setOpenInvestorId(null);
        }}
      />
    </>
  );
}
