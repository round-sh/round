"use client";

import { useRef, useState, useTransition } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "motion/react";
import { AlarmClock, Bot, Check, Clock, FileSignature, MoreHorizontal, PenLine, Plus } from "lucide-react";

import { createAgentAskProposal } from "@/app/(app)/crm/pipeline/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usdCompact } from "@/lib/format";
import {
  FALLBACK_STATUS_STYLE,
  FALLBACK_TIER_STYLE,
  STATUS_STYLES,
  TIER_STYLES,
  agentAskForStatus,
} from "@/lib/crm/stages";
import { ease, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { PendingKindHint, PipelineCard } from "./types";

/**
 * The Bot badge label: when exactly one kind of proposal is pending we can name
 * its provenance + impact; otherwise we fall back to the bare count copy.
 */
function botBadgeLabel(count: number, hint: PendingKindHint | null): string {
  if (hint && count === 1) {
    if (hint === "meeting") return "Meeting synced — review";
    if (hint === "enrichment") return "Enrichment ready — review";
    if (hint === "draft") return "Follow-up drafted — review";
    if (hint === "task") return "Task suggested — review";
  }
  return "Agent proposals waiting — click to review";
}

/** The card body, shared by the draggable card and the DragOverlay copy. */
export function InvestorCardView({
  card,
  showStatusBadge,
  selected,
  overlay,
  onSetNextStep,
}: {
  card: PipelineCard;
  showStatusBadge?: boolean;
  selected?: boolean;
  overlay?: boolean;
  /** Inline-commit a next action; omitted on the drag overlay copy. */
  onSetNextStep?: (card: PipelineCard, text: string) => void;
}) {
  const tier = card.tier ?? "—";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  // Escape cancels — but it unmounts the input, which fires onBlur→commit with
  // the still-typed draft. This ref tells commit to no-op that trailing blur.
  const cancelRef = useRef(false);

  function startEdit() {
    setDraft(card.nextAction ?? "");
    setEditing(true);
  }
  function cancelEdit() {
    cancelRef.current = true;
    setEditing(false);
  }
  function commit() {
    setEditing(false);
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }
    const text = draft.trim();
    if (!onSetNextStep) return;
    if (text === (card.nextAction ?? "")) return;
    onSetNextStep(card, text);
  }
  const canEdit = !overlay && !!onSetNextStep;
  return (
    <motion.div
      // Hover lift + press feedback live on the visual card (not the dnd-kit
      // wrapper, which owns transform) so gestures never fight the drag.
      whileHover={overlay ? undefined : { y: -2 }}
      whileTap={overlay ? undefined : { scale: 0.985 }}
      transition={spring.gentle}
      className={cn(
        "flex flex-col gap-1.5 rounded-md border bg-card p-2.5 text-left shadow-xs transition-[box-shadow,border-color] duration-150 ease-out",
        overlay
          ? "shadow-lg"
          : "hover:border-foreground/20 hover:shadow-md",
        selected && "border-primary/60 ring-2 ring-primary/20",
      )}
    >
      <div className="flex items-center gap-2">
        {selected ? (
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
            <Check className="size-3.5" />
          </span>
        ) : (
          <InvestorAvatarClient name={card.name} logoSrc={card.logoSrc} />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {card.name}
        </span>
        <span
          className={cn(
            "inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded px-1 text-[10px] font-medium",
            TIER_STYLES[tier] ?? FALLBACK_TIER_STYLE,
          )}
        >
          {tier}
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {card.fit != null && (
          <span className="inline-flex items-center gap-1">
            <span className="tabular-nums">{card.fit}</span>
            <span className="h-1 w-6 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary/70"
                style={{ width: `${Math.min(10, Math.max(0, card.fit)) * 10}%` }}
              />
            </span>
          </span>
        )}
        {card.committedAmount != null && card.committedAmount > 0 ? (
          <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-300">
            {usdCompact(card.committedAmount)}
          </span>
        ) : (
          card.checkSize && <span className="truncate tabular-nums">{card.checkSize}</span>
        )}

        <span className="ml-auto inline-flex items-center gap-1">
          {card.isOverdue && (
            <Tooltip>
              <TooltipTrigger asChild>
                <AlarmClock className="size-3.5 text-rose-500" aria-label="Next action overdue" />
              </TooltipTrigger>
              <TooltipContent>Next action overdue</TooltipContent>
            </Tooltip>
          )}
          {card.isStale && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Clock className="size-3.5 text-amber-500" aria-label="Gone quiet" />
              </TooltipTrigger>
              <TooltipContent>Gone quiet — no contact recently</TooltipContent>
            </Tooltip>
          )}
          {card.pendingProposalCount > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1 text-[10px] font-medium text-primary">
                  <Bot className="size-3" />
                  {card.pendingProposalCount}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {botBadgeLabel(card.pendingProposalCount, card.pendingKindHint)}
              </TooltipContent>
            </Tooltip>
          )}
        </span>
      </div>

      {/* The founder's "what do I do today", one line, where the eye lands —
          inline-editable so a next step can be set/changed without the sheet.
          stopPropagation keeps editing from opening the sheet or starting a drag
          (mirrors the quick-actions guard). */}
      {editing ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.15, ease: ease.out }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") cancelEdit();
            }}
            onBlur={commit}
            placeholder="What’s the next move? ⏎"
            className="h-7 text-xs"
          />
        </motion.div>
      ) : card.nextAction ? (
        <button
          type="button"
          disabled={!canEdit}
          title={card.nextAction}
          onClick={(e) => {
            e.stopPropagation();
            startEdit();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="truncate text-left text-xs text-muted-foreground enabled:hover:text-foreground"
        >
          → {card.nextAction}
        </button>
      ) : (
        canEdit &&
        card.noNextStep && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              startEdit();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="inline-flex w-fit items-center gap-1 rounded-md border border-dashed px-1.5 py-0.5 text-[11px] text-muted-foreground/70 transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            <Plus className="size-3" /> Add next step
          </button>
        )
      )}

      {showStatusBadge && (
        <span
          className={cn(
            "inline-flex w-fit items-center rounded-full px-1.5 py-px text-[10px]",
            STATUS_STYLES[card.status] ?? FALLBACK_STATUS_STYLE,
          )}
        >
          {card.status}
        </span>
      )}
    </motion.div>
  );
}

/**
 * Draggable card. Click opens the sheet, cmd/ctrl-click selects (both routed
 * through the board's just-dragged guard), drag moves stage. Keyboard users get
 * Enter/Space to open and the Move-to menu for stage changes — we deliberately
 * don't claim draggable ARIA semantics we can't deliver.
 */
export function InvestorCard({
  card,
  selected,
  showStatusBadge,
  allStatuses,
  onMove,
  onAddToSafe,
  onSetNextStep,
  onCardClick,
}: {
  card: PipelineCard;
  selected?: boolean;
  showStatusBadge?: boolean;
  allStatuses: string[];
  onMove: (card: PipelineCard, status: string) => void;
  onAddToSafe?: (card: PipelineCard) => void;
  /** Inline next-action commit; absent for the parked tray (closed cards). */
  onSetNextStep?: (card: PipelineCard, text: string) => void;
  onCardClick: (card: PipelineCard, withModifier: boolean) => void;
}) {
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `card-${card.id}` });
  const [, startTransition] = useTransition();
  const agentAsk = agentAskForStatus(card.status);

  return (
    <motion.div
      ref={setNodeRef}
      // Only opacity animates here — transform belongs to dnd-kit. Enter/exit
      // fades give cards a gentle appear/remove as they move between lanes.
      initial={{ opacity: 0 }}
      animate={{ opacity: isDragging ? 0.4 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: ease.out }}
      style={{ transform: CSS.Translate.toString(transform) }}
      className="group/card relative"
      {...listeners}
      role="button"
      tabIndex={0}
      onClick={(e) => onCardClick(card, e.metaKey || e.ctrlKey)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onCardClick(card, e.metaKey || e.ctrlKey);
        }
      }}
      aria-label={`${card.name} — ${card.status}`}
    >
      <InvestorCardView
        card={card}
        showStatusBadge={showStatusBadge}
        selected={selected}
        onSetNextStep={onSetNextStep}
      />

      {/* Quick actions — also the guaranteed non-pointer path for moving stage. */}
      <div
        className="absolute right-1.5 top-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/card:opacity-100"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-5 w-5 bg-card p-0 text-muted-foreground"
              aria-label={`Actions for ${card.name}`}
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onCardClick(card, false)}>
              Open details
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Move to</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuLabel className="text-[10px]">
                  Status
                </DropdownMenuLabel>
                {allStatuses.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    disabled={s === card.status}
                    onSelect={() => onMove(card, s)}
                  >
                    {s}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            {onAddToSafe && (
              <DropdownMenuItem onSelect={() => onAddToSafe(card)}>
                <FileSignature /> Add to SAFE
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                startTransition(async () => {
                  await createAgentAskProposal(card.id, agentAsk.ask);
                })
              }
            >
              <PenLine /> {agentAsk.label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.div>
  );
}
