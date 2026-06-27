"use client";

import * as React from "react";
import Link from "next/link";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { InvestorChip } from "@/components/investors/investor-chip";
import { CHECK_STATUS } from "@/lib/round/constants";
import type { InvestmentStatus } from "@/lib/round/types";
import { usd } from "@/lib/format";

/** A check row enriched server-side with its resolved CRM link (if any). */
export type OverviewCheck = {
  id: number | null;
  investor: string;
  amount: number;
  status: InvestmentStatus;
  /** CRM investor id when this check resolves to a real investor; null = free-typed. */
  crmId: number | null;
  logoSrc: string | null;
};

/**
 * The overview "Checks" card. Linked checks render as the shared investor chip
 * (avatar + name) that opens the CRM detail sheet, matching setup and returns;
 * free-typed names stay plain text. Client-only because the sheet is stateful.
 */
export function OverviewChecks({ checks }: { checks: OverviewCheck[] }) {
  const [openInvestorId, setOpenInvestorId] = React.useState<number | null>(null);

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-medium text-muted-foreground">Checks</p>
        <Link href="/round/setup" className="text-xs text-primary underline-offset-2 hover:underline">
          Manage in setup →
        </Link>
      </div>
      <ul className="mt-3 divide-y">
        {checks.map((c, i) => {
          const status = CHECK_STATUS[c.status];
          return (
            <li
              key={c.id ?? i}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm"
            >
              {c.crmId != null ? (
                <InvestorChip
                  name={c.investor || "Unnamed"}
                  logoSrc={c.logoSrc}
                  onClick={() => setOpenInvestorId(c.crmId)}
                />
              ) : (
                <span className="min-w-0 truncate text-foreground">{c.investor || "Unnamed"}</span>
              )}
              <span className="flex shrink-0 items-center gap-3">
                <span className={`text-xs font-medium ${status.className}`}>{status.label}</span>
                <span className="w-20 text-right tabular-nums text-muted-foreground">
                  {usd(c.amount)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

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
