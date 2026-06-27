"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleDashed,
  CircleDot,
  MoreHorizontal,
  Plus,
  X,
} from "lucide-react";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { InvestorChip } from "@/components/investors/investor-chip";
import { InvestmentForm } from "@/components/round/setup/investment-form";
import type { InvestorOption } from "@/components/round/setup/investor-combobox";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { INSTRUMENT_LABEL } from "@/lib/round/constants";
import { resolveCrmInvestorId } from "@/lib/round/link";
import type { EditableScenario } from "@/lib/round/serialize";
import type {
  Investment,
  InvestmentStatus,
  Round,
  RoundModel,
} from "@/lib/round/types";
import { pct, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS_META: Record<
  InvestmentStatus,
  {
    label: string;
    next: InvestmentStatus;
    Icon: typeof CircleDashed;
    className: string;
  }
> = {
  planned: {
    label: "Planned",
    next: "committed",
    Icon: CircleDashed,
    className: "text-muted-foreground/50",
  },
  committed: {
    label: "Committed",
    next: "paid",
    Icon: CircleDot,
    className: "text-amber-600 dark:text-amber-500",
  },
  paid: {
    label: "Paid",
    next: "planned",
    Icon: CircleCheck,
    className: "text-emerald-600 dark:text-emerald-500",
  },
};

export function InvestmentList({
  round,
  investments,
  scenario,
  model,
  investorOptions,
  onChange,
}: {
  round: Round;
  investments: Investment[];
  scenario: EditableScenario;
  model: RoundModel;
  investorOptions: InvestorOption[];
  onChange: (rows: Investment[]) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Investment | null>(null);
  const [formKey, setFormKey] = React.useState(0); // bump to remount + re-seed the form
  const [openInvestorId, setOpenInvestorId] = React.useState<number | null>(null);
  const isSafe = round.kind === "safe";

  // Per-investment fully-diluted ownership, by source investment id.
  const pctById = React.useMemo(() => {
    const m = new Map<number, number>();
    for (const h of model.holders) {
      if (h.investmentId != null) m.set(h.investmentId, h.pct[h.pct.length - 1] ?? 0);
    }
    return m;
  }, [model.holders]);

  // CRM logo by id, so resolved rows can show the investor's avatar.
  const optionById = React.useMemo(
    () => new Map(investorOptions.map((o) => [o.id, o])),
    [investorOptions],
  );

  const openAdd = () => {
    setEditing(null);
    setFormKey((k) => k + 1);
    setOpen(true);
  };
  const openEdit = (inv: Investment) => {
    setEditing(inv);
    setFormKey((k) => k + 1);
    setOpen(true);
  };
  const save = (inv: Investment) => {
    onChange(investments.some((i) => i.id === inv.id) ? investments.map((i) => (i.id === inv.id ? inv : i)) : [...investments, inv]);
  };
  const remove = (inv: Investment) => onChange(investments.filter((i) => i.id !== inv.id));
  const cycleStatus = (inv: Investment) => {
    const next = STATUS_META[inv.status ?? "planned"].next;
    onChange(investments.map((i) => (i.id === inv.id ? { ...i, status: next } : i)));
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= investments.length) return;
    const next = investments.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-lg border bg-card">
        {/* header */}
        <div className="grid min-w-[28rem] grid-cols-[1rem_minmax(0,1fr)_auto_auto_auto_2.5rem] items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
          <span aria-hidden />
          <span>Investor</span>
          <span className="text-right">Amount</span>
          <span className="text-right">{isSafe ? "Cap" : "Price"}</span>
          <span className="text-right">% buys</span>
          <span />
        </div>

        {investments.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            No investors yet — add the {isSafe ? "first SAFE" : "first check"} to see what it buys.
          </div>
        ) : (
          investments.map((inv, i) => {
            const crmId = resolveCrmInvestorId(inv, investorOptions);
            const crmOption = crmId != null ? optionById.get(crmId) : undefined;
            return (
            <div key={inv.id ?? i} className="group grid min-w-[28rem] grid-cols-[1rem_minmax(0,1fr)_auto_auto_auto_2.5rem] items-center gap-3 border-b px-3 py-2 last:border-0 hover:bg-muted/30">
              <StatusDot status={inv.status ?? "planned"} onCycle={() => cycleStatus(inv)} />
              <div className="flex min-w-0 flex-col items-start gap-1">
                <span className="flex max-w-full items-center gap-2">
                  {crmId != null ? (
                    <InvestorChip
                      name={inv.investor || crmOption?.name || "Unnamed"}
                      logoSrc={crmOption?.logoSrc}
                      onClick={() => setOpenInvestorId(crmId)}
                    />
                  ) : (
                    <button type="button" onClick={() => openEdit(inv)} className="min-w-0 text-left">
                      <span className="truncate text-sm font-medium text-foreground">{inv.investor || "Unnamed"}</span>
                    </button>
                  )}
                  <button type="button" onClick={() => openEdit(inv)} aria-label="Edit investment">
                    <Badge variant="secondary">{INSTRUMENT_LABEL[inv.instrument]}</Badge>
                  </button>
                </span>
                {inv.discount && inv.discount > 0 ? (
                  <button type="button" onClick={() => openEdit(inv)} className="text-left">
                    <span className="text-xs text-muted-foreground">−{pct(inv.discount, 0)} discount</span>
                  </button>
                ) : null}
              </div>
              <span className="text-right text-sm tabular-nums text-foreground">{usdCompact(inv.amount)}</span>
              <span className="text-right text-sm tabular-nums text-muted-foreground">
                {isSafe ? (inv.valuationCap ? usdCompact(inv.valuationCap) : "—") : "—"}
              </span>
              <span className="text-right text-sm tabular-nums text-foreground">
                {pctById.has(inv.id ?? -1) ? pct(pctById.get(inv.id ?? -1)!) : "—"}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger aria-label="Investment actions" className="flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuItem onClick={() => openEdit(inv)}>Edit</DropdownMenuItem>
                  <DropdownMenuItem disabled={i === 0} onClick={() => move(i, -1)}>
                    <ChevronUp className="size-3.5" /> Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={i === investments.length - 1} onClick={() => move(i, 1)}>
                    <ChevronDown className="size-3.5" /> Move down
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => remove(inv)}>
                    <X className="size-3.5" /> Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            );
          })
        )}

        <button
          type="button"
          onClick={openAdd}
          className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
        >
          <Plus className="size-3.5" />
          {isSafe ? "Add SAFE" : "Add investor"}
        </button>
      </div>

      <InvestmentForm key={formKey} open={open} onOpenChange={setOpen} round={round} scenario={scenario} investorOptions={investorOptions} initial={editing} onSave={save} />

      {/* Detail for a check linked to a real CRM investor. */}
      <InvestorSheet
        key={openInvestorId ?? "sheet-none"}
        investorId={openInvestorId}
        onOpenChange={(o) => {
          if (!o) setOpenInvestorId(null);
        }}
      />
    </div>
  );
}

/** Quick status indicator — click cycles planned → committed → paid. */
function StatusDot({
  status,
  onCycle,
}: {
  status: InvestmentStatus;
  onCycle: () => void;
}) {
  const meta = STATUS_META[status];
  return (
    <button
      type="button"
      onClick={onCycle}
      title={`${meta.label} — click to mark ${STATUS_META[meta.next].label.toLowerCase()}`}
      aria-label={`Status: ${meta.label}. Click to mark ${meta.next}.`}
      className="flex items-center justify-center"
    >
      <meta.Icon className={cn("size-4 transition-colors", meta.className)} />
    </button>
  );
}
