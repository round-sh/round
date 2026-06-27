"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { InvestorChip } from "@/components/investors/investor-chip";
import { AGE_DOT_CLASS, type AgeDot } from "@/lib/crm/signals";
import { transition } from "@/lib/motion";

/**
 * One ranked signal row, serialized server-side from the same deterministic
 * engines the CRM uses (lib/crm/signals.ts thresholds + buildTaskSuggestions
 * ranking + impactLabel). The home can't nag a different set than the CRM.
 */
export type NeedsRow = {
  /** Stable suggestion key (drives React key + dedupe). */
  key: string;
  investorId: number;
  name: string;
  logoSrc: string | null;
  /** Sentence-case reason, e.g. "Quiet 12d — advanced stage". */
  reason: string;
  /** "$2M · Term sheet" raise-stake context, when the investor carries one. */
  impactLabel: string | null;
  /** Freshness lane for the row's dot (semantic color from AGE_DOT_CLASS). */
  tone: AgeDot;
};

/**
 * The "Needs you today" rail — the top 3-5 ranked deterministic signals (stale
 * advanced investors, follow-ups due/overdue, meetings with no follow-up). Each
 * row is an investor chip that opens the existing read-only InvestorSheet, so
 * the home surfaces work without duplicating the CRM's mutation surface.
 *
 * Client-only because the sheet is stateful, mirroring OverviewChecks.
 */
export function NeedsYouToday({ rows }: { rows: NeedsRow[] }) {
  const [openInvestorId, setOpenInvestorId] = React.useState<number | null>(null);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-heading text-[15px] font-normal text-foreground">Needs you today</h2>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/40 p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Nothing needs you right now — your pipeline is current.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border bg-card p-2">
          <ul className="divide-y">
            {rows.map((row, i) => (
              <motion.li
                key={row.key}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...transition.enter, delay: i * 0.04 }}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 py-2 text-sm"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${AGE_DOT_CLASS[row.tone]}`}
                    aria-hidden
                  />
                  <InvestorChip
                    name={row.name}
                    logoSrc={row.logoSrc}
                    onClick={() => setOpenInvestorId(row.investorId)}
                  />
                </span>
                <span className="flex min-w-0 shrink items-center gap-3">
                  <span className="min-w-0 truncate text-right text-muted-foreground">{row.reason}</span>
                  {row.impactLabel ? (
                    <span className="hidden shrink-0 tabular-nums text-muted-foreground/70 @sm/panel:inline">
                      {row.impactLabel}
                    </span>
                  ) : null}
                </span>
              </motion.li>
            ))}
          </ul>
          <div className="flex justify-end px-2 pb-1 pt-2">
            <Link
              href="/crm/tasks"
              className="text-xs text-primary underline-offset-2 hover:underline"
            >
              Open tasks →
            </Link>
          </div>
        </div>
      )}

      {/* Read-only detail for the investor a row opens. */}
      <InvestorSheet
        key={openInvestorId ?? "needs-sheet-none"}
        investorId={openInvestorId}
        onOpenChange={(o) => {
          if (!o) setOpenInvestorId(null);
        }}
      />
    </section>
  );
}
