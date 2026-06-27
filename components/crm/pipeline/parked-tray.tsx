"use client";

import { useDroppable } from "@dnd-kit/core";
import { ChevronRight } from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { StageGroup } from "@/lib/crm/stages";
import { cn } from "@/lib/utils";

import { InvestorCard } from "./investor-card";
import type { PipelineCard } from "./types";

/** A droppable zone for one parked status (Passed / On hold). */
function ParkedZone({
  status,
  cards,
  allStatuses,
  onMove,
  onAddToSafe,
  onCardClick,
}: {
  status: string;
  cards: PipelineCard[];
  allStatuses: string[];
  onMove: (card: PipelineCard, status: string) => void;
  onAddToSafe: (card: PipelineCard) => void;
  onCardClick: (card: PipelineCard, withModifier: boolean) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `status-${status}` });
  return (
    <div
      ref={setNodeRef}
      aria-label={`${status} — ${cards.length} investors`}
      className={cn(
        "flex min-h-20 flex-1 flex-col gap-2 rounded-md border border-dashed p-2 transition-colors",
        isOver && "border-primary/50 bg-primary/5",
      )}
    >
      <p className="text-[10px] font-medium text-muted-foreground">
        {status} <span className="tabular-nums">({cards.length})</span>
      </p>
      <div className="grid grid-cols-1 gap-2 @xl/panel:grid-cols-2 @4xl/panel:grid-cols-4">
        {cards.map((card) => (
          <InvestorCard
            key={card.id}
            card={card}
            allStatuses={allStatuses}
            onMove={onMove}
            onAddToSafe={onAddToSafe}
            onCardClick={onCardClick}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Always-visible mini drop target in the tray header, so a card can be parked
 * even while the tray is collapsed (the zones inside don't exist when closed).
 */
function ParkedChip({ status, count }: { status: string; count: number }) {
  // Distinct droppable id — `status-…` belongs to the expanded zone below.
  const { isOver, setNodeRef } = useDroppable({ id: `chip-${status}` });
  return (
    <span
      ref={setNodeRef}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[10px] text-muted-foreground transition-colors",
        isOver && "border-primary/60 bg-primary/10 text-primary",
      )}
    >
      {status} <span className="tabular-nums">{count}</span>
    </span>
  );
}

/**
 * The collapsed strip under the board for Passed / On hold. Cards drag in (to
 * park) and back out (to revive); the tray stays out of the funnel's way.
 */
export function ParkedTray({
  groups,
  cardsForStatus,
  allStatuses,
  onMove,
  onAddToSafe,
  onCardClick,
}: {
  groups: StageGroup[];
  cardsForStatus: (status: string) => PipelineCard[];
  allStatuses: string[];
  onMove: (card: PipelineCard, status: string) => void;
  onAddToSafe: (card: PipelineCard) => void;
  onCardClick: (card: PipelineCard, withModifier: boolean) => void;
}) {
  const statuses = groups.flatMap((g) => g.statuses);

  return (
    <Collapsible className="group/tray rounded-lg border bg-card/40">
      <div className="flex w-full items-center gap-1.5 px-3 py-1.5">
        <CollapsibleTrigger className="flex items-center gap-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
          <ChevronRight className="size-3.5 transition-transform group-data-[state=open]/tray:rotate-90" />
          Parked
        </CollapsibleTrigger>
        <span className="ml-auto inline-flex items-center gap-1.5">
          {statuses.map((s) => (
            <ParkedChip key={s} status={s} count={cardsForStatus(s).length} />
          ))}
        </span>
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-2 p-2 pt-0 @2xl/panel:flex-row">
          {statuses.map((status) => (
            <ParkedZone
              key={status}
              status={status}
              cards={cardsForStatus(status)}
              allStatuses={allStatuses}
              onMove={onMove}
              onAddToSafe={onAddToSafe}
              onCardClick={onCardClick}
            />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
