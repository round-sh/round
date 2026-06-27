"use client";

import { AlarmClock, Bot, ChevronRight, Clock } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { usdCompact } from "@/lib/format";
import {
  FALLBACK_STATUS_STYLE,
  FALLBACK_TIER_STYLE,
  STATUS_STYLES,
  TIER_STYLES,
  groupForStatus,
  type StageGroup,
} from "@/lib/crm/stages";
import { cn } from "@/lib/utils";

import type { GhostProposal, PipelineCard } from "./types";

/**
 * The same funnel as the board, as collapsible stage sections — the scannable
 * view at 150+ targets. Rows open the shared investor sheet; attention flags
 * and pending-agent chips carry over so the list isn't a downgrade.
 */
export function PipelineListView({
  cards,
  groups,
  ghosts,
  filtersActive,
  totalCount,
  onOpen,
}: {
  cards: PipelineCard[];
  groups: StageGroup[];
  ghosts: GhostProposal[];
  filtersActive: boolean;
  totalCount: number;
  onOpen: (card: PipelineCard) => void;
}) {
  const ghostInvestorIds = new Set(ghosts.map((g) => g.investorId));

  return (
    <div className="flex flex-col gap-2">
      {filtersActive && (
        <p className="text-xs text-muted-foreground">
          Showing {cards.length} of {totalCount}
        </p>
      )}
      {groups.map((group) => {
        const rows = cards.filter((c) => groupForStatus(groups, c.status).id === group.id);
        const committedSum = rows.reduce((sum, c) => sum + (c.committedAmount ?? 0), 0);
        return (
          <Collapsible
            key={group.id}
            defaultOpen={!group.collapsed && rows.length > 0}
            className="group/section rounded-lg border bg-card"
          >
            <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left">
              <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/section:rotate-90" />
              <span className="text-xs font-medium text-muted-foreground">
                {group.label}
              </span>
              <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
                {rows.length}
              </span>
              {committedSum > 0 && (
                <span className="text-[10px] tabular-nums text-emerald-700 dark:text-emerald-300">
                  {usdCompact(committedSum)}
                </span>
              )}
            </CollapsibleTrigger>
            <CollapsibleContent>
              {rows.length === 0 ? (
                <p className="px-3 pb-3 text-xs text-muted-foreground/60">
                  {filtersActive ? "Hidden by filters." : "No investors here."}
                </p>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className="cursor-pointer border-t hover:bg-muted/40"
                        onClick={() => onOpen(row)}
                      >
                        <td className="px-3 py-2 font-medium text-foreground">
                          <span className="flex items-center gap-2">
                            <InvestorAvatarClient name={row.name} logoSrc={row.logoSrc} />
                            {row.name}
                            {row.isOverdue && (
                              <AlarmClock className="size-3.5 shrink-0 text-rose-500" aria-label="Next action overdue" />
                            )}
                            {row.isStale && (
                              <Clock className="size-3.5 shrink-0 text-amber-500" aria-label="Gone quiet" />
                            )}
                            {(row.pendingProposalCount > 0 || ghostInvestorIds.has(row.id)) && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1 text-[10px] font-medium text-primary">
                                <Bot className="size-3" />
                                {row.pendingProposalCount > 0 ? row.pendingProposalCount : ""}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "inline-flex h-5 min-w-5 items-center justify-center rounded px-1.5 text-xs font-medium",
                              TIER_STYLES[row.tier ?? "—"] ?? FALLBACK_TIER_STYLE,
                            )}
                          >
                            {row.tier ?? "—"}
                          </span>
                        </td>
                        <td className="hidden max-w-[200px] truncate px-3 py-2 text-xs text-muted-foreground @3xl/panel:table-cell">
                          {row.nextAction && `→ ${row.nextAction}`}
                        </td>
                        <td className="hidden px-3 py-2 text-muted-foreground @2xl/panel:table-cell">
                          {row.contact}
                        </td>
                        <td className="hidden px-3 py-2 tabular-nums text-muted-foreground @2xl/panel:table-cell">
                          {row.committedAmount ? usdCompact(row.committedAmount) : row.checkSize}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2 py-0.5 text-xs",
                              STATUS_STYLES[row.status] ?? FALLBACK_STATUS_STYLE,
                            )}
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}
