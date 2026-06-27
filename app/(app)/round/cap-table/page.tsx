"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { CapTableSignal } from "@/components/round/cap-table-signal";
import { withColors } from "@/components/round/colors";
import { HolderRow } from "@/components/round/holder-row";
import { SectionCard } from "@/components/round/section-card";
import { StageBar, StageLegend } from "@/components/round/stage-bar";
import { StatCard } from "@/components/round/stat-card";
import { useRound } from "@/components/round/round-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataGrid, type GridColumn } from "@/components/ui/data-grid";
import { copyToClipboard } from "@/lib/clipboard";
import { pct, shares, usdPrice } from "@/lib/format";
import { finalStageIndex, finalStageLabel } from "@/lib/round/select";
import type { Holder } from "@/lib/round/types";
import { cn } from "@/lib/utils";

type ColoredHolder = Holder & { color: string };

export default function Page() {
  const { model, scenario } = useRound();
  const [showIntermediate, setShowIntermediate] = useState(false);
  const [copied, setCopied] = useState(false);

  const stages = model.stages;
  const finalIdx = finalStageIndex(model);
  const colored = withColors(model.holders);

  // First priced stage (where SAFEs convert into the cap).
  const firstPriced = model.pricedRounds[0];
  const firstPricedStage = firstPriced
    ? stages.findIndex((st) => st.roundId === firstPriced.roundId)
    : -1;

  // SAFE-converted investors: the engine keys them with a `-safe` suffix.
  const safeRows = colored.filter((h) => h.kind === "investor" && h.key.endsWith("-safe"));

  const lastPrice = model.pricedRounds.at(-1)?.pricePerShare ?? 0;
  const fdShares = model.totals.at(-1) ?? 0;

  // ONE reconciliation guardrail: ownership at the final stage must total 100%.
  const finalTotalPct = colored.reduce((a, h) => a + (h.pct[finalIdx] ?? 0), 0);
  const reconciled = Math.abs(finalTotalPct - 1) < 0.005;
  const finalLabel = finalStageLabel(model);

  // Intermediate stages = everything between today (0) and the final stage.
  const intermediate = stages
    .map((st, i) => ({ st, i }))
    .filter(({ i }) => i > 0 && i < finalIdx);

  // Copy a tab-separated holder / round / final-% / shares table to the clipboard
  // so the founder can paste ownership straight into counsel or an investor note.
  const copyOwnership = async () => {
    if (colored.length === 0) return;
    const header = ["Holder", "Round", `% at ${finalLabel}`, "Shares"].join("\t");
    const body = colored
      .map((h) =>
        [h.label, h.roundName ?? "—", pct(h.pct[finalIdx] ?? 0), shares(h.shares[finalIdx] ?? 0)].join("\t"),
      )
      .join("\n");
    if (await copyToClipboard(`${header}\n${body}`)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  const columns: GridColumn<ColoredHolder>[] = [
    {
      id: "holder",
      header: "Holder",
      sortable: true,
      get: (h) => h.label,
      cell: (h) => (
        <span className="flex items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: h.color }} />
          <span className="text-foreground">{h.label}</span>
        </span>
      ),
    },
    {
      id: "round",
      header: "Round",
      sortable: true,
      get: (h) => h.roundName ?? "—",
    },
    ...stages.map<GridColumn<ColoredHolder>>((st, i) => ({
      id: `stage-${i}`,
      header: st.label,
      align: "right",
      sortable: true,
      get: (h) => h.pct[i] ?? 0,
      cell: (h) => {
        const p = h.pct[i] ?? 0;
        // Emphasize the final stage (today-vs-final reads first); mute the intermediates.
        const tone = i === finalIdx ? "font-medium text-foreground" : "text-muted-foreground";
        return p > 0.00005 ? <span className={tone}>{pct(p)}</span> : <span className="text-muted-foreground">—</span>;
      },
    })),
    {
      id: "shares-final",
      header: "Shares",
      align: "right",
      sortable: true,
      get: (h) => h.shares[finalIdx] ?? 0,
      cell: (h) => shares(h.shares[finalIdx] ?? 0),
    },
  ];

  return (
    <>
      <CapTableSignal
        reconciled={reconciled}
        offBy={finalTotalPct - 1}
        hasHolders={colored.length > 0}
        hasPricedRound={Boolean(firstPriced)}
        finalLabel={finalLabel}
        scenarioName={scenario.name}
      />

      <div className="grid gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
        <StatCard label="Founder % final" value={pct(model.founder.founderPctFinal)} accent />
        <StatCard label="Team % final" value={pct(model.founder.teamPctFinal)} />
        <StatCard label="Last price / share" value={usdPrice(lastPrice)} sub={model.pricedRounds.at(-1)?.name} />
        <StatCard label="Fully-diluted shares" value={shares(fdShares)} />
        {firstPriced ? (
          <StatCard
            label="SAFEs convert to"
            value={pct(model.safePct)}
            sub={`of ${firstPriced.name}`}
          />
        ) : null}
      </div>

      <SectionCard title="Ownership by stage" description="Stacked common, options, and investors after each priced round.">
        <div className="flex flex-col gap-6">
          {/* Lead with the founder's #1 question: own today vs. after this round. */}
          <div className="flex flex-col gap-2">
            <p className="font-heading text-[15px] font-normal text-foreground">Today → {finalLabel}</p>
            <p className="text-xs text-muted-foreground">
              How ownership shifts from today to after your last priced round
            </p>
          </div>
          <div className="grid gap-6 @2xl/panel:grid-cols-2">
            {[0, finalIdx]
              .filter((idx, i, arr) => arr.indexOf(idx) === i)
              .map((idx) => (
                <div key={`compare-${idx}`} className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">{stages[idx]?.label}</p>
                  <StageBar holders={model.holders} stage={idx} />
                  <StageLegend holders={model.holders} stage={idx} />
                </div>
              ))}
          </div>

          {intermediate.length > 0 ? (
            <div className="flex flex-col gap-4 border-t pt-4">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowIntermediate((v) => !v)}
                className="-mx-2 w-fit gap-1.5 px-2 text-muted-foreground"
              >
                {showIntermediate ? "Hide" : "Show"} {intermediate.length} intermediate{" "}
                {intermediate.length === 1 ? "round" : "rounds"}
                <ChevronDown
                  className={cn("size-4 transition-transform", showIntermediate && "rotate-180")}
                />
              </Button>
              {showIntermediate ? (
                <div className="flex flex-col gap-6">
                  {intermediate.map(({ st, i }) => (
                    <div key={`${String(st.roundId)}-${i}`} className="flex flex-col gap-2">
                      <p className="text-xs font-medium text-muted-foreground">{st.label}</p>
                      <StageBar holders={model.holders} stage={i} />
                      <StageLegend holders={model.holders} stage={i} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </SectionCard>

      {safeRows.length > 0 && firstPricedStage >= 0 ? (
        <SectionCard
          title="SAFE conversion"
          description={`Converted into ${firstPriced?.name ?? "the first priced round"} at ${usdPrice(firstPriced?.pricePerShare ?? 0)} / share.`}
        >
          <div className="divide-y">
            {safeRows.map((h) => (
              <HolderRow
                key={h.key}
                color={h.color}
                label={h.label}
                right={
                  <>
                    <span className="text-muted-foreground">{shares(h.shares[firstPricedStage] ?? 0)} sh</span>
                    <span className="w-14 text-right font-medium text-foreground">{pct(h.pct[firstPricedStage] ?? 0)}</span>
                  </>
                }
              />
            ))}
          </div>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Holders"
        description="Ownership % at each stage, ending share counts."
        action={
          colored.length === 0 ? null : (
            <div className="flex items-center gap-2">
              {/* The strip owns the off-by alarm; show the calm badge here only
                  when clean so the page never double-flags the same signal. */}
              {reconciled ? <Badge variant="secondary">Reconciled · 100%</Badge> : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={copyOwnership}
                className="h-7 px-2.5 text-xs"
              >
                <span className="transition-opacity duration-150">{copied ? "Copied" : "Copy ownership"}</span>
              </Button>
            </div>
          )
        }
        contentClassName="p-0"
      >
        <DataGrid
          gridId="cap-table-holders"
          columns={columns}
          rows={colored}
          stickyFirst
          initialSort={[{ id: `stage-${finalIdx}`, desc: true }]}
          empty="Add a priced round in Setup to see ownership by stage."
        />
      </SectionCard>
    </>
  );
}
