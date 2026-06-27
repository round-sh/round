"use client";

import { useMemo, useState, useTransition } from "react";
import { useDroppable } from "@dnd-kit/core";
import { AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bot,
  Check,
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";

import {
  approveProposals,
  deleteStage,
  renameStage,
  reorderStages,
} from "@/app/(app)/crm/pipeline/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usdCompact } from "@/lib/format";
import { defaultStatusForGroup, type StageGroup } from "@/lib/crm/stages";
import { cn } from "@/lib/utils";

import { InvestorCard } from "./investor-card";
import type { Notice } from "./notice-bar";
import { ProposalGhostCard } from "./proposal-ghost-card";
import type { GhostProposal, PipelineCard } from "./types";

/** Cards rendered before "Show all" — keeps a 150-card lane scannable + fast. */
const LANE_CAP = 30;

type SortKey = "rank" | "fit" | "tier" | "recent";

const SORT_LABELS: Record<SortKey, string> = {
  rank: "Rank",
  fit: "Fit",
  tier: "Tier",
  recent: "Recently active",
};

function sortCards(cards: PipelineCard[], key: SortKey): PipelineCard[] {
  if (key === "rank") return cards; // server order is already rank, nulls last
  const sorted = [...cards];
  if (key === "fit") sorted.sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1));
  if (key === "tier") sorted.sort((a, b) => (a.tier ?? "Z").localeCompare(b.tier ?? "Z"));
  if (key === "recent") sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return sorted;
}

/** Drop target for one granular status, revealed while a drag is in flight. */
function StatusDropChip({ status }: { status: string }) {
  const { isOver, setNodeRef } = useDroppable({ id: `status-${status}` });
  return (
    <span
      ref={setNodeRef}
      className={cn(
        "inline-flex flex-1 items-center justify-center rounded-full border border-dashed px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors",
        isOver && "border-primary/60 bg-primary/10 text-primary",
      )}
    >
      {status}
    </span>
  );
}

/** One kanban column: droppable target, header menu, sort, cap, ghost stack. */
export function PipelineColumn({
  group,
  groups,
  boardGroups,
  index,
  cards,
  visible,
  filtersActive,
  dragActive,
  selection,
  ghosts,
  allStatuses,
  onMove,
  onAddToSafe,
  onSetNextStep,
  onCardClick,
  onNotice,
}: {
  group: StageGroup;
  groups: StageGroup[];
  boardGroups: StageGroup[];
  index: number;
  cards: PipelineCard[];
  visible: Set<number>;
  filtersActive: boolean;
  dragActive: boolean;
  selection: Set<number>;
  ghosts: GhostProposal[];
  allStatuses: string[];
  onMove: (card: PipelineCard, status: string, label?: string) => void;
  onAddToSafe: (card: PipelineCard) => void;
  onSetNextStep: (card: PipelineCard, text: string) => void;
  onCardClick: (card: PipelineCard, withModifier: boolean) => void;
  onNotice: (notice: Notice) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `group-${group.id}` });
  const [, startTransition] = useTransition();
  const [renaming, setRenaming] = useState(false);
  const [label, setLabel] = useState(group.label);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reassignTo, setReassignTo] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [expanded, setExpanded] = useState(false);
  const [ghostsExpanded, setGhostsExpanded] = useState(false);

  const shown = useMemo(() => {
    const filtered = cards.filter((c) => visible.has(c.id));
    return sortCards(filtered, sortKey);
  }, [cards, visible, sortKey]);
  const capped = expanded ? shown : shown.slice(0, LANE_CAP);
  const committedSum = shown.reduce((sum, c) => sum + (c.committedAmount ?? 0), 0);
  const defaultStatus = defaultStatusForGroup(group);
  const stackGhosts = ghosts.length > 3 && !ghostsExpanded;

  function commitRename() {
    setRenaming(false);
    const next = label.trim();
    if (!next || next === group.label) {
      setLabel(group.label);
      return;
    }
    startTransition(async () => {
      const res = await renameStage(group.id, next);
      if (!res.ok) {
        setLabel(group.label);
        onNotice({ tone: "error", text: res.error ?? "Couldn't rename the column." });
      }
    });
  }

  function move(delta: number) {
    const order = boardGroups.map((g) => g.id);
    const from = order.indexOf(group.id);
    const to = from + delta;
    if (to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to], order[from]];
    const parked = groups.filter((g) => g.collapsed).map((g) => g.id);
    startTransition(async () => {
      const res = await reorderStages([...order, ...parked]);
      if (!res.ok) onNotice({ tone: "error", text: res.error ?? "Couldn't reorder the columns." });
    });
  }

  function confirmDelete() {
    const target = reassignTo ? Number(reassignTo) : undefined;
    setConfirmingDelete(false);
    startTransition(async () => {
      const res = await deleteStage(group.id, target);
      if (!res.ok) onNotice({ tone: "error", text: res.error ?? "Couldn't delete the column." });
    });
  }

  function approveAllGhosts() {
    const ids = ghosts.map((g) => g.proposalId);
    startTransition(async () => {
      const res = await approveProposals(ids);
      if (!res.ok) onNotice({ tone: "error", text: res.error ?? "Batch approve failed." });
      else if (res.warning) onNotice({ tone: "warning", text: res.warning });
      else onNotice({ tone: "default", text: `Applied ${ids.length} agent moves.` });
    });
  }

  return (
    <section
      ref={setNodeRef}
      aria-label={`${group.label} — ${shown.length} investors`}
      className={cn(
        "flex max-h-[max(20rem,calc(100dvh-21rem))] w-56 shrink-0 flex-col rounded-lg border bg-card/60 transition-colors @4xl/panel:w-auto @4xl/panel:min-w-48 @4xl/panel:max-w-80 @4xl/panel:flex-1",
        isOver && "border-primary/50 ring-2 ring-primary/20",
      )}
    >
      <header className="flex items-center gap-1.5 px-2.5 pb-1 pt-2">
        {renaming ? (
          <Input
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setLabel(group.label);
                setRenaming(false);
              }
            }}
            className="h-6 px-1.5 text-xs font-medium"
          />
        ) : (
          <>
            <h3 className="truncate text-xs font-medium text-muted-foreground">
              {group.label}
            </h3>
            <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
              {filtersActive ? `${shown.length} of ${cards.length}` : cards.length}
            </span>
            {committedSum > 0 && (
              <span className="text-[10px] tabular-nums text-emerald-700 dark:text-emerald-300">
                {usdCompact(committedSum)}
              </span>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-5 w-5 p-0 text-muted-foreground"
                  aria-label={`Manage ${group.label} column`}
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="flex items-center gap-1.5 text-[10px]">
                  <ArrowUpDown className="size-3" /> Sort by
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                    <DropdownMenuRadioItem key={k} value={k}>
                      {SORT_LABELS[k]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setRenaming(true)}>
                  <Pencil /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem disabled={index === 0} onSelect={() => move(-1)}>
                  <ArrowLeft /> Move left
                </DropdownMenuItem>
                <DropdownMenuItem disabled={index === boardGroups.length - 1} onSelect={() => move(1)}>
                  <ArrowRight /> Move right
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
                  <Trash2 /> Delete column…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </header>

      {/* While dragging over a multi-status lane, expose each status as its own
          target so a drop can land on "Met", not silently become "Replied". */}
      {dragActive && group.statuses.length > 1 && (
        <div className="flex gap-1 px-2 pb-1">
          {group.statuses.map((s) => (
            <StatusDropChip key={s} status={s} />
          ))}
        </div>
      )}

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2 pt-1">
        {stackGhosts ? (
          <div className="flex flex-col gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary/5 p-2.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
              <Bot className="size-3.5" /> {ghosts.length} agent moves
            </p>
            <div className="flex items-center gap-1.5">
              <Button size="sm" className="h-6 gap-1 px-2 text-xs" onClick={approveAllGhosts}>
                <Check className="size-3" /> Approve all
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 gap-1 px-2 text-xs"
                onClick={() => setGhostsExpanded(true)}
              >
                <ChevronDown className="size-3" /> Review
              </Button>
            </div>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {ghosts.map((g) => (
              <ProposalGhostCard
                key={g.proposalId}
                ghost={g}
                onError={(text) => onNotice({ tone: "error", text })}
              />
            ))}
          </AnimatePresence>
        )}

        {/* initial={false} keeps the first paint instant; only cards added or
            removed afterward (lane moves, filters) animate in/out. */}
        <AnimatePresence initial={false}>
          {capped.map((card) => (
            <InvestorCard
              key={card.id}
              card={card}
              selected={selection.has(card.id)}
              showStatusBadge={group.statuses.length > 1 && card.status !== defaultStatus}
              allStatuses={allStatuses}
              onMove={onMove}
              onAddToSafe={onAddToSafe}
              onSetNextStep={onSetNextStep}
              onCardClick={onCardClick}
            />
          ))}
        </AnimatePresence>

        {shown.length > capped.length && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="rounded-md border border-dashed py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            Show all {shown.length}
          </button>
        )}

        {shown.length === 0 && ghosts.length === 0 && (
          <div className="flex min-h-28 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground/60">
            {filtersActive && cards.length > 0 ? `${cards.length} hidden by filters` : "Drop here"}
          </div>
        )}
      </div>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete “{group.label}”?</DialogTitle>
            <DialogDescription>
              {cards.length > 0
                ? `${cards.length} investor${cards.length === 1 ? "" : "s"} sit in this column — pick where they should go.`
                : "The column is empty; this only removes the lane."}
            </DialogDescription>
          </DialogHeader>
          {cards.length > 0 && (
            <Select value={reassignTo} onValueChange={setReassignTo}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Move investors to…" />
              </SelectTrigger>
              <SelectContent>
                {groups
                  .filter((g) => g.id !== group.id)
                  .map((g) => (
                    <SelectItem key={g.id} value={String(g.id)}>
                      {g.label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={cards.length > 0 && !reassignTo}
              onClick={confirmDelete}
            >
              Delete column
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
