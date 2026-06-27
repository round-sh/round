"use client";

import { useOptimistic, useState, useTransition } from "react";

import {
  cancelTask,
  completeTask,
  createTask,
  rescheduleTask,
  reopenTask,
  restoreTask,
  setTaskPinned,
  updateTask,
} from "@/app/(app)/crm/tasks/actions";
import { dueLabel as fmtDueLabel, localIso, taskBucket } from "@/lib/crm/dates";
import {
  ADVANCED_STATUSES as ADVANCED_STAGES,
  ENGAGED_STATUSES as ENGAGED_STAGES,
} from "@/lib/crm/stages";

import type { TaskNotice } from "./task-notice";
import type { InvestorOption } from "./task-sheet";
import type { TaskTicket } from "./types";

type OptimisticAction =
  | { kind: "patch"; id: number; patch: Partial<TaskTicket> }
  | { kind: "add"; ticket: TaskTicket };

/** Raise context the completion celebration reads — the round name and gap. */
export type RaiseCelebrationInput = { roundName: string | null; gap: number };

type Params = {
  open: TaskTicket[];
  done: TaskTicket[];
  investors: InvestorOption[];
  raise: RaiseCelebrationInput;
  /** Revalidate the server data after an optimistic mutation. */
  refresh: () => void;
  /** Surface a transient notice (celebration / undo / error). */
  setNotice: (notice: TaskNotice | null) => void;
};

/**
 * The optimistic task mutations behind the board: complete / reopen, reschedule,
 * snooze-overdue, pin, cancel + undo, inline text edit, and quick-add. Owns the
 * `useOptimistic` buffer, the completion-celebration copy, and the "leaving" set
 * that holds a row in its filled-check confirm pose for a beat before its exit.
 */
export function useTaskActions({ open, done, investors, raise, refresh, setNotice }: Params) {
  const [, startTransition] = useTransition();
  const [items, apply] = useOptimistic(
    [...open, ...done],
    (state: TaskTicket[], action: OptimisticAction) => {
      if (action.kind === "add") return [action.ticket, ...state];
      return state.map((t) => (t.id === action.id ? { ...t, ...action.patch } : t));
    },
  );

  // Ids mid-completion — the row shows the filled-check confirm pop for a beat
  // before its animated exit, so checking off reads as a deliberate move.
  const [leaving, setLeaving] = useState<Set<number>>(new Set());

  const raiseMovingCount = items.filter(
    (t) => t.status === "open" && t.stageLabel && ENGAGED_STAGES.has(t.stageLabel),
  ).length;

  function celebrateCompletion(t: TaskTicket, snapshot: TaskTicket[], movingLeft: number) {
    // Reaching zero is the most loaded moment on a "do" surface — own it first,
    // so a single click never stacks two celebrations.
    const wasLastOpen = snapshot.filter((x) => x.status === "open" && x.id !== t.id).length === 0;
    if (wasLastOpen) {
      setNotice({
        tone: "celebrate",
        text:
          raise.roundName && raise.gap > 0
            ? `Inbox zero — every move toward your ${raise.roundName} is logged.`
            : "Inbox zero — all clear.",
      });
      return;
    }
    const wasLastOverdue =
      t.bucket === "overdue" &&
      snapshot.filter((x) => x.status === "open" && x.bucket === "overdue" && x.id !== t.id)
        .length === 0;
    const advanced = t.stageLabel && ADVANCED_STAGES.has(t.stageLabel) && t.investorName;
    const engaged = t.stageLabel && ENGAGED_STAGES.has(t.stageLabel) && t.investorName;
    if (advanced) {
      setNotice({ tone: "celebrate", text: `Nice — that moves ${t.investorName} toward closing.` });
    } else if (wasLastOverdue) {
      setNotice({ tone: "celebrate", text: "Overdue cleared 🎉" });
    } else if (engaged) {
      // The everyday "you moved the raise" beat — quiet, no confetti.
      setNotice({
        tone: "default",
        text: `That keeps ${t.investorName} warm — ${Math.max(0, movingLeft - 1)} left moving the round.`,
      });
    }
  }

  function setDone(t: TaskTicket, toDone: boolean) {
    if (toDone) {
      const snapshot = items;
      setLeaving((prev) => new Set(prev).add(t.id));
      startTransition(async () => {
        apply({ kind: "patch", id: t.id, patch: { status: "done" } });
        await completeTask(t.id);
        celebrateCompletion(t, snapshot, raiseMovingCount);
        refresh();
      });
      // Clear the confirm flag once the exit has played.
      window.setTimeout(() => {
        setLeaving((prev) => {
          const next = new Set(prev);
          next.delete(t.id);
          return next;
        });
      }, 360);
      return;
    }
    startTransition(async () => {
      apply({ kind: "patch", id: t.id, patch: { status: "open" } });
      await reopenTask(t.id);
      refresh();
    });
  }

  function reschedule(t: TaskTicket, dueAt: string | null) {
    const now = new Date();
    startTransition(async () => {
      apply({
        kind: "patch",
        id: t.id,
        patch: { dueAt, bucket: taskBucket(dueAt, now), dueLabel: fmtDueLabel(dueAt, now) },
      });
      await rescheduleTask(t.id, dueAt);
      refresh();
    });
  }

  // Returning after a few days, the overdue lane is the most loaded one — one
  // click reschedules every overdue task to today so the founder triages from a
  // clean slate. Rows re-bucket with the lanes' existing spring on refresh.
  function snoozeOverdueToToday(rows: TaskTicket[]) {
    if (rows.length === 0) return;
    const now = new Date();
    const today = localIso(now);
    startTransition(async () => {
      for (const t of rows) {
        apply({
          kind: "patch",
          id: t.id,
          patch: { dueAt: today, bucket: taskBucket(today, now), dueLabel: fmtDueLabel(today, now) },
        });
      }
      try {
        await Promise.all(rows.map((t) => rescheduleTask(t.id, today)));
      } catch {
        // A failed reschedule must not leave rows looking snoozed — surface it
        // and let the refresh below reconcile the optimistic patch to truth.
        setNotice({ tone: "default", text: "Couldn’t snooze every task — showing the saved state." });
      } finally {
        refresh();
      }
    });
  }

  function togglePin(t: TaskTicket) {
    startTransition(async () => {
      apply({ kind: "patch", id: t.id, patch: { pinned: !t.pinned } });
      await setTaskPinned(t.id, !t.pinned);
      refresh();
    });
  }

  function cancel(t: TaskTicket) {
    startTransition(async () => {
      apply({ kind: "patch", id: t.id, patch: { status: "canceled" } });
      await cancelTask(t.id);
      setNotice({
        tone: "default",
        text: `Task #${t.id} canceled`,
        onUndo: () =>
          startTransition(async () => {
            await restoreTask(t.id);
            refresh();
          }),
      });
      refresh();
    });
  }

  function saveText(t: TaskTicket, text: string) {
    if (!text.trim() || text.trim() === t.text) return;
    startTransition(async () => {
      apply({ kind: "patch", id: t.id, patch: { text: text.trim() } });
      await updateTask(t.id, { text });
      refresh();
    });
  }

  function quickAdd(input: { text: string; investorId: number | null; dueAt: string | null }) {
    const now = new Date();
    const inv = input.investorId != null ? investors.find((i) => i.id === input.investorId) : null;
    const temp: TaskTicket = {
      id: -Date.now(),
      text: input.text,
      notes: null,
      bucket: taskBucket(input.dueAt, now),
      dueAt: input.dueAt,
      dueLabel: fmtDueLabel(input.dueAt, now),
      status: "open",
      pinned: false,
      investorId: input.investorId,
      investorName: inv?.name ?? null,
      logoSrc: inv?.logoSrc ?? null,
      stageLabel: null,
      stageStyle: null,
      impactLabel: null,
      impactScore: 0,
      meeting: null,
      createdAt: null,
    };
    startTransition(async () => {
      apply({ kind: "add", ticket: temp });
      await createTask(input);
      refresh();
    });
  }

  return {
    items,
    leaving,
    raiseMovingCount,
    setDone,
    reschedule,
    snoozeOverdueToToday,
    togglePin,
    cancel,
    saveText,
    quickAdd,
  };
}

export type TaskActions = ReturnType<typeof useTaskActions>;
