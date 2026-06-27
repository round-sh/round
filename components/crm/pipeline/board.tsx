"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Plus } from "lucide-react";

import { addStage } from "@/app/(app)/crm/pipeline/actions";
import { Input } from "@/components/ui/input";
import { defaultStatusForGroup, groupForStatus, type StageGroup } from "@/lib/crm/stages";

import { PipelineColumn } from "./column";
import { InvestorCardView } from "./investor-card";
import type { Notice } from "./notice-bar";
import { ParkedTray } from "./parked-tray";
import type { GhostProposal, PipelineCard } from "./types";

/**
 * The kanban surface: drag mechanics, columns, the parked tray, add-column.
 * All state that outlives a drag (optimistic cards, filters, selection, the
 * sheet, dialogs, notices) lives in PipelineClient — this component only turns
 * gestures into `onRequestMove` calls.
 */
export function PipelineBoard({
  cards,
  visible,
  filtersActive,
  groups,
  ghosts,
  selection,
  onRequestMove,
  onAddToSafe,
  onSetNextStep,
  onOpen,
  onToggleSelect,
  onNotice,
}: {
  cards: PipelineCard[];
  visible: Set<number>;
  filtersActive: boolean;
  groups: StageGroup[];
  ghosts: GhostProposal[];
  selection: Set<number>;
  onRequestMove: (card: PipelineCard, status: string, label?: string) => void;
  onAddToSafe: (card: PipelineCard) => void;
  onSetNextStep: (card: PipelineCard, text: string) => void;
  onOpen: (card: PipelineCard) => void;
  onToggleSelect: (id: number) => void;
  onNotice: (notice: Notice) => void;
}) {
  const [, startTransition] = useTransition();
  const [activeCard, setActiveCard] = useState<PipelineCard | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  // Suppresses the native click that follows a drop, so dropping a card
  // doesn't immediately open the investor sheet.
  const recentDragRef = useRef(false);

  // Distance threshold keeps plain clicks (open the sheet) from starting a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const boardGroups = groups.filter((g) => !g.collapsed);
  const parkedGroups = groups.filter((g) => g.collapsed);
  const allStatuses = useMemo(() => groups.flatMap((g) => g.statuses), [groups]);

  const cardsForGroup = (group: StageGroup) =>
    cards.filter((c) => groupForStatus(groups, c.status).id === group.id);
  const cardsForStatus = (status: string) => cards.filter((c) => c.status === status);

  /** Card click routed through the just-dragged guard; modifier-click selects. */
  function handleCardClick(card: PipelineCard, withModifier: boolean) {
    if (recentDragRef.current) return;
    if (withModifier) onToggleSelect(card.id);
    else onOpen(card);
  }

  function onDragStart(event: DragStartEvent) {
    const card = cards.find((c) => `card-${c.id}` === event.active.id);
    setActiveCard(card ?? null);
  }

  function onDragEnd(event: DragEndEvent) {
    const card = activeCard;
    setActiveCard(null);
    recentDragRef.current = true;
    setTimeout(() => {
      recentDragRef.current = false;
    }, 150);
    if (!card || !event.over) return;
    const overId = String(event.over.id);

    if (overId.startsWith("group-")) {
      const group = groups.find((g) => `group-${g.id}` === overId);
      if (!group) return;
      if (groupForStatus(groups, card.status).id === group.id) {
        // Within-lane drags don't reorder (rank drives order) — say so once.
        onNotice({ tone: "hint", text: "Drag across lanes to change stage." });
        return;
      }
      onRequestMove(card, defaultStatusForGroup(group), group.label);
    } else if (overId.startsWith("status-")) {
      onRequestMove(card, overId.slice("status-".length));
    } else if (overId.startsWith("chip-")) {
      onRequestMove(card, overId.slice("chip-".length));
    }
  }

  function submitNewColumn() {
    const name = newColumnName.trim();
    setAddingColumn(false);
    setNewColumnName("");
    if (!name) return;
    startTransition(async () => {
      const res = await addStage(name);
      if (!res.ok) onNotice({ tone: "error", text: res.error ?? "Couldn't add the column." });
    });
  }

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="flex items-start gap-3 overflow-x-auto pb-2">
        {boardGroups.map((group, i) => (
          <PipelineColumn
            key={group.id}
            group={group}
            groups={groups}
            index={i}
            boardGroups={boardGroups}
            cards={cardsForGroup(group)}
            visible={visible}
            filtersActive={filtersActive}
            dragActive={activeCard !== null}
            selection={selection}
            ghosts={ghosts.filter((g) => groupForStatus(groups, g.proposedStatus).id === group.id)}
            allStatuses={allStatuses}
            onMove={onRequestMove}
            onAddToSafe={onAddToSafe}
            onSetNextStep={onSetNextStep}
            onCardClick={handleCardClick}
            onNotice={onNotice}
          />
        ))}

        {/* Add a column — a custom column is just a custom status. */}
        <div className="w-56 shrink-0 pt-1 @4xl/panel:w-44">
          {addingColumn ? (
            <Input
              autoFocus
              value={newColumnName}
              onChange={(e) => setNewColumnName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitNewColumn();
                if (e.key === "Escape") {
                  setAddingColumn(false);
                  setNewColumnName("");
                }
              }}
              onBlur={() => {
                // Click-away cancels; Enter is the only way to create.
                setAddingColumn(false);
                setNewColumnName("");
              }}
              placeholder="Column name ⏎"
              className="h-8 text-sm"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAddingColumn(true)}
              className="inline-flex h-8 w-full items-center justify-start gap-1.5 rounded-md border border-dashed px-2.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              <Plus className="size-3.5" /> Add column
            </button>
          )}
        </div>
      </div>

      {parkedGroups.length > 0 && (
        <ParkedTray
          groups={parkedGroups}
          cardsForStatus={(status) => cardsForStatus(status).filter((c) => visible.has(c.id))}
          allStatuses={allStatuses}
          onMove={onRequestMove}
          onAddToSafe={onAddToSafe}
          onCardClick={handleCardClick}
        />
      )}

      <DragOverlay dropAnimation={null}>
        {activeCard ? (
          <div className="w-56 rotate-2 opacity-90">
            <InvestorCardView card={activeCard} overlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
