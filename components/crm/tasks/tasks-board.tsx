"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { useKeydownListener } from "@/hooks/use-keydown-listener";
import { localIso } from "@/lib/crm/dates";
import { riseVariants, staggerContainer } from "@/lib/motion";
import type { TaskSuggestion } from "@/lib/crm/task-suggestions";

import { deriveBoard, laneScent, type GroupBy } from "./group-tasks";
import { HeroCard } from "./hero-card";
import { Lane } from "./lane";
import { ProposedLane, type TaskProposal } from "./proposed-lane";
import { QuickAdd } from "./quick-add";
import { SuggestedLane } from "./suggested-lane";
import { TaskNoticeBar, type TaskNotice } from "./task-notice";
import { TaskRow } from "./task-row";
import { TaskSheet, type InvestorOption } from "./task-sheet";
import { Header, TerminalState, type RaiseSummary } from "./tasks-header";
import { useTaskActions } from "./use-task-actions";
import type { TaskTicket } from "./types";

export type { RaiseSummary } from "./tasks-header";

/**
 * The founder's daily "do" surface. Open tasks group into urgency lanes (or by
 * investor / stage), ordered within each by raise impact. A "Right now" hero
 * spotlights the single highest-leverage move; the header ties the whole board
 * to the live raise. Rows edit via an explicit pencil; the row itself opens a
 * relational detail sheet. Keyboard-first (c/j/k/e/x/p/t). Optimistic, then
 * revalidate via router.refresh.
 */
export function TasksBoard({
  open,
  done,
  suggestions,
  proposals,
  activeRoundName,
  investors,
  raise,
}: {
  open: TaskTicket[];
  done: TaskTicket[];
  suggestions: TaskSuggestion[];
  proposals: TaskProposal[];
  activeRoundName: string | null;
  investors: InvestorOption[];
  raise: RaiseSummary;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();

  const [notice, setNotice] = useState<TaskNotice | null>(null);
  const [sheetId, setSheetId] = useState<number | null>(null);
  const [investorSheetId, setInvestorSheetId] = useState<number | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const quickAddRef = useRef<HTMLInputElement>(null);

  const actions = useTaskActions({ open, done, investors, raise, refresh, setNotice });
  const { items, leaving } = actions;

  const setDone = actions.setDone;
  const reschedule = actions.reschedule;
  const togglePin = actions.togglePin;
  // saveText clears the inline-edit state first, then defers to the optimistic
  // mutation — the edit flag lives in the shell, the write in the hook.
  function saveText(t: TaskTicket, text: string) {
    setEditingId(null);
    actions.saveText(t, text);
  }

  const { openItems, doneItems, hero, groups, flatIds } = useMemo(
    () => deriveBoard(items, groupBy),
    [items, groupBy],
  );

  const raiseMovingCount = actions.raiseMovingCount;

  const sheetTask = sheetId != null ? items.find((t) => t.id === sheetId) ?? null : null;
  // The sheet's prev/next triage walks the same pinned→impact→due order the
  // lanes render, including the spotlit hero — so it never skips #1. The hero is
  // sliced out of the lanes but is still the first move, so it leads here.
  const triageIds = useMemo(
    () => [...(hero ? [hero.id] : []), ...flatIds],
    [hero, flatIds],
  );
  const sheetIdx = sheetId != null ? triageIds.indexOf(sheetId) : -1;
  // A pending agent move targeting the open task — surfaced in the sheet so the
  // founder approves "due Thu" or "mark done" in place, with a one-glance diff.
  const sheetProposal =
    sheetId != null ? proposals.find((p) => p.taskId === sheetId) ?? null : null;
  const overdueCount = openItems.filter((t) => t.bucket === "overdue").length;
  // The warm "all clear" moment fires whenever there's no open work left —
  // a full Done history below it is fine and expected. Pending agent proposals
  // are open work to triage too, so they hold the terminal state back.
  const showTerminal =
    openItems.length === 0 && suggestions.length === 0 && proposals.length === 0;

  // ── Keyboard control ───────────────────────────────────────────────────────
  // The handler reads the live `items` each keypress; use-keydown-listener keeps
  // it in a ref so it never re-subscribes on an optimistic patch.
  useKeydownListener((e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.repeat) return; // holding a key must not flood completeTask/reschedule
    const idx = activeId == null ? -1 : flatIds.indexOf(activeId);
    // Per-row actions self-bootstrap to the first row, so the very first
    // keypress visibly selects a row instead of no-opping.
    const targetId = activeId ?? flatIds[0] ?? null;
    const targetTask = targetId == null ? null : items.find((t) => t.id === targetId) ?? null;

    switch (e.key) {
      case "?":
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      case "c":
        e.preventDefault();
        quickAddRef.current?.focus();
        return;
      case "j":
      case "ArrowDown": {
        if (flatIds.length === 0) return;
        e.preventDefault();
        setActiveId(flatIds[Math.min(idx + 1, flatIds.length - 1)] ?? flatIds[0]);
        return;
      }
      case "k":
      case "ArrowUp": {
        if (flatIds.length === 0) return;
        e.preventDefault();
        setActiveId(idx <= 0 ? flatIds[0] : flatIds[idx - 1]);
        return;
      }
      case "Enter":
        if (targetId != null) {
          e.preventDefault();
          setActiveId(targetId);
          setSheetId(targetId);
        }
        return;
      case "x":
        if (targetTask) {
          e.preventDefault();
          setActiveId(targetTask.id);
          setDone(targetTask, true);
        }
        return;
      case "e":
        if (targetId != null) {
          e.preventDefault();
          setActiveId(targetId);
          setEditingId(targetId);
        }
        return;
      case "p":
        if (targetTask) {
          e.preventDefault();
          setActiveId(targetTask.id);
          togglePin(targetTask);
        }
        return;
      case "t":
        if (targetTask) {
          e.preventDefault();
          setActiveId(targetTask.id);
          reschedule(targetTask, tomorrowIso());
        }
        return;
    }
  });

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-3"
    >
      <motion.div variants={riseVariants}>
        <Header
          openCount={openItems.length}
          overdueCount={overdueCount}
          raise={raise}
          raiseMovingCount={raiseMovingCount}
          groupBy={groupBy}
          onGroupBy={setGroupBy}
          shortcutsOpen={shortcutsOpen}
          onShortcutsOpenChange={setShortcutsOpen}
        />
      </motion.div>

      <AnimatePresence mode="popLayout" initial={false}>
        {hero && (
          <motion.div
            key={hero.id}
            variants={riseVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            layout
          >
            <HeroCard
              task={hero}
              onDone={() => setDone(hero, true)}
              onReschedule={(d) => reschedule(hero, d)}
              onOpen={() => setSheetId(hero.id)}
              onOpenInvestor={setInvestorSheetId}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div variants={riseVariants} className="mt-2">
        <QuickAdd investors={investors} inputRef={quickAddRef} onAdd={actions.quickAdd} />
      </motion.div>

      {proposals.length > 0 && (
        <motion.div variants={riseVariants}>
          <ProposedLane proposals={proposals} onApplied={refresh} />
        </motion.div>
      )}

      <motion.div variants={riseVariants}>
        <SuggestedLane suggestions={suggestions} onAdded={refresh} />
      </motion.div>

      {showTerminal && (
        <motion.div variants={riseVariants}>
          <TerminalState raise={raise} />
        </motion.div>
      )}

      {groups.map((g) => (
        <Lane
          key={g.key}
          label={g.label}
          count={g.rows.length}
          defaultOpen={g.defaultOpen}
          scent={laneScent(groupBy, g)}
          headerAction={
            groupBy === "due" && g.key === "overdue" && g.rows.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  actions.snoozeOverdueToToday(g.rows);
                }}
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
              >
                Snooze all to today
              </button>
            ) : undefined
          }
        >
          {g.rows.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              active={activeId === t.id}
              editing={editingId === t.id}
              completing={leaving.has(t.id)}
              hideStage={groupBy === "investor"}
              handlers={{
                onActivate: () => setActiveId(t.id),
                onToggle: () => setDone(t, true),
                onOpen: () => setSheetId(t.id),
                onOpenInvestor: setInvestorSheetId,
                onStartEdit: () => setEditingId(t.id),
                onSaveText: saveText,
                onCancelEdit: () => setEditingId(null),
                onReschedule: reschedule,
                onPin: togglePin,
                onCancel: actions.cancel,
              }}
            />
          ))}
        </Lane>
      ))}

      {doneItems.length > 0 && (
        <Lane label="Done" count={doneItems.length} defaultOpen={false} muted>
          {doneItems.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              done
              handlers={{
                onToggle: () => setDone(t, false),
                onOpen: () => setSheetId(t.id),
                onOpenInvestor: setInvestorSheetId,
                onSaveText: saveText,
                onReschedule: reschedule,
                onPin: togglePin,
                onCancel: actions.cancel,
              }}
            />
          ))}
        </Lane>
      )}

      <TaskNoticeBar notice={notice} onDismiss={() => setNotice(null)} />

      <TaskSheet
        key={sheetId ?? "task-sheet-none"}
        task={sheetTask}
        investors={investors}
        activeRoundName={activeRoundName}
        proposal={sheetProposal}
        index={sheetIdx >= 0 ? sheetIdx : undefined}
        total={triageIds.length}
        onPrev={
          sheetIdx > 0 ? () => setSheetId(triageIds[sheetIdx - 1]) : undefined
        }
        onNext={
          sheetIdx >= 0 && sheetIdx < triageIds.length - 1
            ? () => setSheetId(triageIds[sheetIdx + 1])
            : undefined
        }
        onOpenChange={(o) => !o && setSheetId(null)}
        onOpenInvestor={(id) => {
          setSheetId(null);
          setInvestorSheetId(id);
        }}
        onMutated={refresh}
      />

      <InvestorSheet
        key={investorSheetId ?? "sheet-none"}
        investorId={investorSheetId}
        onOpenChange={(o) => !o && setInvestorSheetId(null)}
      />
    </motion.div>
  );
}

function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localIso(d);
}
