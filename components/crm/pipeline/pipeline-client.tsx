"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";

import {
  addInvestorToSafe,
  createAgentAskProposal,
  updateInvestorStatus,
  updateNextAction,
} from "@/app/(app)/crm/pipeline/actions";
import { usd } from "@/lib/format";
import { agentAskForStatus, type StageGroup } from "@/lib/crm/stages";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";

import { BoardToolbar, type PipelineFilters } from "./board-toolbar";
import { PipelineBoard } from "./board";
import { CommitDialog } from "./commit-dialog";
import { PipelineListView } from "./list-view";
import { NoticeBar, type Notice } from "./notice-bar";
import { PassObjectionDialog } from "./pass-objection-dialog";
import { SelectionBar } from "./selection-bar";
import { TodayRail } from "./today-rail";
import type { GhostProposal, PipelineCard, RoundSourceOption } from "./types";
import { ViewToggle } from "./view-toggle";

/**
 * Client shell for the pipeline page. Owns everything the two views share:
 * the optimistic card state and its single mutation path, search/filter state
 * (filters HIDE non-matches; lanes show "x of y"), bulk selection, the shared
 * investor sheet, and the notice/undo bar. The board renders drag mechanics;
 * the list renders the same cards as scannable rows.
 */

type Move = {
  id: number;
  status: string;
  committedAmount?: number | null;
  /** Inline next-step edit; when set, the card also leaves the "no next step" band. */
  nextAction?: string | null;
};

export type LastMove = {
  card: PipelineCard;
  fromStatus: string;
  toLabel: string;
  fromCommittedAmount: number | null;
  roundSourceId: number | null;
  roundSourceDelta: number;
};

export type MoveOpts = {
  commit?: {
    committedAmount?: number | null;
    roundSourceId?: number | null;
    roundSourceDelta?: number;
  };
  undoable?: boolean;
  toLabel?: string;
  celebrate?: string;
};

const EMPTY_FILTERS: PipelineFilters = { query: "", tiers: [], fitMin: false, attention: false };

export function PipelineClient({
  cards,
  groups,
  ghosts,
  sources,
  initialView,
  initialAttention,
}: {
  cards: PipelineCard[];
  groups: StageGroup[];
  ghosts: GhostProposal[];
  sources: RoundSourceOption[];
  initialView: "board" | "list";
  initialAttention: boolean;
}) {
  const [, startTransition] = useTransition();
  const [optimisticCards, applyMove] = useOptimistic(cards, (state: PipelineCard[], move: Move) =>
    state.map((c) =>
      c.id === move.id
        ? {
            ...c,
            status: move.status,
            committedAmount:
              move.committedAmount !== undefined ? move.committedAmount : c.committedAmount,
            nextAction: move.nextAction !== undefined ? move.nextAction : c.nextAction,
            // A freshly-set next step clears the attention flag so the card
            // leaves the Today rail's "no next step" band immediately.
            noNextStep:
              move.nextAction !== undefined && move.nextAction ? false : c.noNextStep,
          }
        : c,
    ),
  );

  const [view, setView] = useState<"board" | "list">(initialView);
  const [filters, setFilters] = useState<PipelineFilters>({
    ...EMPTY_FILTERS,
    attention: initialAttention,
  });
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [commitTarget, setCommitTarget] = useState<{ card: PipelineCard; toStatus: string } | null>(null);
  const [objectionTarget, setObjectionTarget] = useState<PipelineCard | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The Today rail is collapsed by default, but auto-opens when the founder
  // deep-links from the "Needs attention" tile (?attention=1).
  const [todayOpen, setTodayOpen] = useState(initialAttention);

  // View is sticky in the URL without a server round-trip.
  function switchView(next: "board" | "list") {
    setView(next);
    const url = next === "list" ? "/crm/pipeline?view=list" : "/crm/pipeline";
    window.history.replaceState(null, "", url);
  }

  // Esc clears the bulk selection.
  useEffect(() => {
    if (selection.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelection(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection.size]);

  const filtersActive =
    filters.query.trim() !== "" || filters.tiers.length > 0 || filters.fitMin || filters.attention;

  const visible = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    const ids = new Set<number>();
    for (const c of optimisticCards) {
      if (q && !c.name.toLowerCase().includes(q) && !(c.contact ?? "").toLowerCase().includes(q))
        continue;
      if (filters.tiers.length > 0 && !filters.tiers.includes(c.tier ?? "")) continue;
      if (filters.fitMin && (c.fit ?? 0) < 7) continue;
      if (filters.attention && !c.isStale && !c.isOverdue) continue;
      ids.add(c.id);
    }
    return ids;
  }, [optimisticCards, filters]);

  const visibleCards = useMemo(
    () => optimisticCards.filter((c) => visible.has(c.id)),
    [optimisticCards, visible],
  );

  /** One mutation path for drags, menus, the sheet, bulk moves, and undo. */
  function moveCard(card: PipelineCard, toStatus: string, opts?: MoveOpts) {
    const fromStatus = card.status;
    const fromCommittedAmount = card.committedAmount;
    startTransition(async () => {
      applyMove({
        id: card.id,
        status: toStatus,
        committedAmount:
          opts?.commit && "committedAmount" in opts.commit
            ? (opts.commit.committedAmount ?? null)
            : undefined,
      });
      const res = await updateInvestorStatus(card.id, toStatus, opts?.commit);
      if (!res.ok) {
        setNotice({ tone: "error", text: res.error ?? "The move didn't save." });
        return;
      }
      const undoMove: LastMove | undefined =
        opts?.undoable !== false
          ? {
              card,
              fromStatus,
              toLabel: opts?.toLabel ?? toStatus,
              fromCommittedAmount,
              roundSourceId: opts?.commit?.roundSourceId ?? null,
              roundSourceDelta: opts?.commit?.roundSourceDelta ?? 0,
            }
          : undefined;
      // A markdown-sync warning must not eat the undo — show both together.
      if (res.warning) setNotice({ tone: "warning", text: res.warning, undoMove });
      else if (opts?.celebrate) setNotice({ tone: "celebrate", text: opts.celebrate, undoMove });
      else if (undoMove)
        setNotice({ tone: "default", text: `${card.name} → ${undoMove.toLabel}`, undoMove });
    });
  }

  /** Add an investor to the live raise round as a planned SAFE (card menu). */
  function addToSafe(card: PipelineCard) {
    startTransition(async () => {
      const res = await addInvestorToSafe(card.id);
      if (!res.ok) {
        setNotice({ tone: "error", text: res.error ?? "Couldn't add to the round." });
        return;
      }
      if (res.warning) setNotice({ tone: "warning", text: res.warning });
      else setNotice({ tone: "default", text: res.message ?? `Added ${card.name} to the round.` });
    });
  }

  /** Delegate a stage-aware draft to the agent (Today rail + card). */
  function askAgent(card: PipelineCard) {
    startTransition(async () => {
      const { ask } = agentAskForStatus(card.status);
      const res = await createAgentAskProposal(card.id, ask);
      if (res.ok)
        setNotice({ tone: "default", text: `Queued a draft for ${card.name} — review in Approvals.` });
      else setNotice({ tone: "error", text: res.error ?? "Couldn't queue the draft." });
    });
  }

  /** Set/clear an investor's next action inline (Today rail + card). */
  function setNextStep(card: PipelineCard, text: string) {
    const next = text.trim();
    startTransition(async () => {
      // Optimistically reflect the new next step so the card updates and drops
      // out of the rail's "no next step" band before the server round-trip.
      applyMove({ id: card.id, status: card.status, nextAction: next || null });
      const res = await updateNextAction(card.id, text);
      if (!res.ok) setNotice({ tone: "error", text: res.error ?? "Couldn’t save the next step." });
      else setNotice({ tone: "default", text: `Next step set for ${card.name}.` });
    });
  }

  function undo(move: LastMove) {
    setNotice(null);
    const current = optimisticCards.find((c) => c.id === move.card.id) ?? move.card;
    moveCard(current, move.fromStatus, {
      undoable: false,
      commit: {
        committedAmount: move.fromCommittedAmount,
        roundSourceId: move.roundSourceId,
        roundSourceDelta: -move.roundSourceDelta,
      },
    });
  }

  /** Route a move through the right interaction (commit dialog / objection). */
  function requestMove(card: PipelineCard, toStatus: string, toLabel?: string) {
    if (toStatus === card.status) return;
    if (toStatus === "Committed") {
      setCommitTarget({ card, toStatus });
      return;
    }
    moveCard(card, toStatus, { toLabel });
    if (toStatus === "Passed") setObjectionTarget(card);
  }

  function toggleSelect(id: number) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedCards = optimisticCards.filter((c) => selection.has(c.id));

  function bulkMove(status: string) {
    if (status === "Committed") {
      setNotice({
        tone: "hint",
        text: "Commits need an amount — drag cards to Committed one at a time.",
      });
      return;
    }
    const targets = [...selectedCards];
    setSelection(new Set());
    for (const card of targets) {
      if (card.status !== status) moveCard(card, status, { undoable: false });
    }
    setNotice({ tone: "default", text: `Moved ${targets.length} to ${status}.` });
  }

  // Sheet navigation walks the current filtered view, in board (rank) order.
  const selectedIndex = selectedId == null ? -1 : visibleCards.findIndex((c) => c.id === selectedId);
  const selectedCard = selectedIndex >= 0 ? visibleCards[selectedIndex] : (optimisticCards.find((c) => c.id === selectedId) ?? null);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <BoardToolbar filters={filters} onChange={setFilters} />
        <div className="ml-auto">
          <ViewToggle view={view} onChange={switchView} />
        </div>
      </div>

      <TodayRail
        cards={optimisticCards}
        ghosts={ghosts}
        open={todayOpen}
        onOpenChange={setTodayOpen}
        onOpen={(card) => setSelectedId(card.id)}
        onAskAgent={askAgent}
        onSetNextStep={setNextStep}
        onShowAttention={() => setFilters((f) => ({ ...f, attention: true }))}
      />

      {view === "list" ? (
        <PipelineListView
          cards={visibleCards}
          groups={groups}
          ghosts={ghosts}
          filtersActive={filtersActive}
          totalCount={optimisticCards.length}
          onOpen={(card) => setSelectedId(card.id)}
        />
      ) : (
        <PipelineBoard
          cards={optimisticCards}
          visible={visible}
          filtersActive={filtersActive}
          groups={groups}
          ghosts={ghosts}
          selection={selection}
          onRequestMove={requestMove}
          onAddToSafe={addToSafe}
          onSetNextStep={setNextStep}
          onOpen={(card) => setSelectedId(card.id)}
          onToggleSelect={toggleSelect}
          onNotice={setNotice}
        />
      )}

      {selection.size > 0 ? (
        <SelectionBar
          count={selection.size}
          cards={selectedCards}
          groups={groups}
          onMove={bulkMove}
          onClear={() => setSelection(new Set())}
          onNotice={setNotice}
        />
      ) : (
        <NoticeBar notice={notice} onDismiss={() => setNotice(null)} onUndo={undo} />
      )}

      <CommitDialog
        key={commitTarget ? `commit-${commitTarget.card.id}` : "commit-none"}
        target={commitTarget}
        sources={sources}
        onCancel={() => setCommitTarget(null)}
        onConfirm={(amount, sourceId) => {
          const t = commitTarget;
          setCommitTarget(null);
          if (!t) return;
          moveCard(t.card, t.toStatus, {
            toLabel: "Committed",
            celebrate: `${t.card.name} committed ${usd(amount)} 🎉`,
            commit: {
              committedAmount: amount,
              roundSourceId: sourceId,
              roundSourceDelta: sourceId ? amount : 0,
            },
          });
        }}
      />

      <PassObjectionDialog
        key={objectionTarget ? `pass-${objectionTarget.id}` : "pass-none"}
        card={objectionTarget}
        onClose={() => setObjectionTarget(null)}
        onError={(text) => setNotice({ tone: "error", text })}
      />

      <InvestorSheet
        key={selectedId ?? "sheet-none"}
        investorId={selectedId}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        board={
          selectedCard
            ? {
                card: selectedCard,
                allStatuses: groups.flatMap((g) => g.statuses),
                onMove: (card, status) => requestMove(card, status),
                onPrev:
                  selectedIndex > 0
                    ? () => setSelectedId(visibleCards[selectedIndex - 1].id)
                    : undefined,
                onNext:
                  selectedIndex >= 0 && selectedIndex < visibleCards.length - 1
                    ? () => setSelectedId(visibleCards[selectedIndex + 1].id)
                    : undefined,
                index: selectedIndex >= 0 ? selectedIndex : undefined,
                total: visibleCards.length,
              }
            : null
        }
      />
    </div>
  );
}
