"use client";

import { useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  ExternalLink,
  Pin,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";

import {
  approveTaskProposal,
  cancelTask,
  completeTask,
  dismissTaskProposal,
  rescheduleTask,
  restoreTask,
  setTaskPinned,
  updateTask,
} from "@/app/(app)/crm/tasks/actions";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { TaskBucket } from "@/lib/crm/dates";
import { ADVANCED_STATUSES as ADVANCED_STAGES } from "@/lib/crm/stages";
import { riseVariants, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { TaskProposal } from "./proposed-lane";
import { SnoozePopover } from "./snooze-popover";
import type { TaskTicket } from "./types";

/** Investor option for the reassign select. */
export type InvestorOption = { id: number; name: string; logoSrc: string | null };

// The due pill's tone, by urgency lane: overdue reads rose, today the user
// accent, everything else stays quiet. Mirrors the board's tiering without
// pulling its full five-tone amber ladder into a single-task header.
const DUE_TONE: Record<TaskBucket, string> = {
  overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  today: "bg-primary/10 text-primary",
  week: "bg-muted text-muted-foreground",
  later: "bg-muted text-muted-foreground",
  none: "bg-muted text-muted-foreground",
};

/**
 * The full task — Linear-style detail, but relational and agent-native. The hero
 * groks one task's state in under a second (Cal Sans title + due/overdue pill +
 * the raise line it advances), an AgentProposalBanner lets the founder approve a
 * pending agent move in place, and the primary actions pin to a sticky footer.
 * Inherits the investor-sheet's design language: staggered reveal, success cues,
 * and a j/k + Cmd+Enter keyboard loop.
 */
export function TaskSheet({
  task,
  investors,
  activeRoundName,
  proposal,
  index,
  total,
  onOpenChange,
  onOpenInvestor,
  onMutated,
  onPrev,
  onNext,
}: {
  task: TaskTicket | null;
  investors: InvestorOption[];
  activeRoundName: string | null;
  /** A pending agent move targeting this task, surfaced as an in-place banner. */
  proposal?: TaskProposal | null;
  /** Triage position (0-based) + size of the board's current ordered view. */
  index?: number;
  total?: number;
  onOpenChange: (open: boolean) => void;
  onOpenInvestor: (id: number) => void;
  onMutated: () => void;
  /** Triage walk over the board's current ordered task list. */
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const proposalAction = useProposalAction();
  // The parent keys this component by task id, so it remounts per task — local
  // drafts seed straight from props, no syncing effect needed.
  const [title, setTitle] = useState(task?.text ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [editingTitle, setEditingTitle] = useState(false);
  // Inline error surface — a failed server action shows under the action row
  // instead of failing silently.
  const [actionError, setActionError] = useState<string | null>(null);
  // Transient success cues: a hero ring pulse on complete, a due-pill flash on
  // reschedule. Both clear after one beat; motion-safe via the global config.
  const [celebrate, setCelebrate] = useState(false);
  const [rescheduled, setRescheduled] = useState(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rescheduleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Esc resets the title then unmounts the Input, whose blur would otherwise
  // re-run commitTitle with the stale edited title (Esc would silently save).
  // This guard lets only the first resolution per edit act; reset on edit start.
  const titleResolvedRef = useRef(false);

  if (!task) return <Sheet open={false} onOpenChange={onOpenChange} />;

  function pulseCelebrate() {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setCelebrate(true);
    celebrateTimer.current = setTimeout(() => setCelebrate(false), 600);
  }

  function pulseReschedule() {
    if (rescheduleTimer.current) clearTimeout(rescheduleTimer.current);
    setRescheduled(true);
    rescheduleTimer.current = setTimeout(() => setRescheduled(false), 600);
  }

  // Run a mutation, surface its error, and refresh the board on success. Every
  // task action returns { ok, error? }, so the loop stays honest.
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, onOk?: () => void) =>
    startTransition(async () => {
      setActionError(null);
      const res = await fn();
      if (!res.ok) {
        setActionError(res.error ?? "Something went wrong.");
        return;
      }
      onOk?.();
      onMutated();
    });

  const commitTitle = () => {
    if (titleResolvedRef.current) return;
    titleResolvedRef.current = true;
    setEditingTitle(false);
    if (title.trim() && title.trim() !== task.text) run(() => updateTask(task.id, { text: title }));
    else setTitle(task.text);
  };
  const saveNotes = () => {
    if ((notes.trim() || null) !== (task.notes ?? null)) run(() => updateTask(task.id, { notes }));
  };

  const canceled = task.status === "canceled";
  const done = task.status === "done";
  const showsRoundContext =
    task.stageLabel && ADVANCED_STAGES.has(task.stageLabel) && activeRoundName;
  const hasNav = onPrev != null || onNext != null;
  const hasCounter = index != null && total != null && total > 0;

  // Cmd/Ctrl+Enter commits whatever draft is focused (title or notes) and closes;
  // j/k + arrows walk prev/next, but never while typing in a field.
  function onSheetKeyDown(e: React.KeyboardEvent) {
    const el = e.target as HTMLElement | null;
    const typing =
      el != null &&
      (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (editingTitle) commitTitle();
      else saveNotes();
      onOpenChange(false);
      return;
    }
    if (typing) return;
    if ((e.key === "ArrowUp" || e.key === "k") && onPrev) {
      e.preventDefault();
      onPrev();
    } else if ((e.key === "ArrowDown" || e.key === "j") && onNext) {
      e.preventDefault();
      onNext();
    }
  }

  return (
    <Sheet open={task !== null} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        revealStagger
        onKeyDown={onSheetKeyDown}
        className="@container/panel flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md"
      >
        <motion.div variants={riseVariants}>
          <SheetHeader className="gap-1.5 pb-2">
            <div className="flex items-center gap-2 pr-8">
              <SheetDescription className="font-mono text-[11px] tabular-nums">
                Task #{task.id}
              </SheetDescription>
              {hasNav && (
                <span className="ml-auto flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    disabled={!onPrev}
                    onClick={onPrev}
                    aria-label="Previous task"
                  >
                    <ChevronUp className="size-4" />
                  </Button>
                  {hasCounter && (
                    <span className="px-0.5 text-xs tabular-nums text-muted-foreground">
                      {index! + 1} of {total}
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    disabled={!onNext}
                    onClick={onNext}
                    aria-label="Next task"
                  >
                    <ChevronDown className="size-4" />
                  </Button>
                </span>
              )}
            </div>

            {/* Cal Sans inline-editable title — the canonical sheet title idiom.
                A one-shot accent ring pulses here when the task completes. */}
            <SheetTitle asChild>
              <motion.div
                animate={
                  celebrate
                    ? {
                        boxShadow: [
                          "0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)",
                          "0 0 0 3px color-mix(in srgb, var(--primary) 40%, transparent)",
                          "0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)",
                        ],
                      }
                    : { boxShadow: "0 0 0 0 transparent" }
                }
                transition={spring.gentle}
                className="rounded-md"
              >
                {editingTitle ? (
                  <Input
                    autoFocus
                    aria-label="Task title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={commitTitle}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitTitle();
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        titleResolvedRef.current = true;
                        setTitle(task.text);
                        setEditingTitle(false);
                      }
                    }}
                    className="h-auto border-0 bg-transparent px-0 font-heading text-[15px] font-normal shadow-none focus-visible:ring-0"
                    placeholder="Task title"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      titleResolvedRef.current = false;
                      setEditingTitle(true);
                    }}
                    className={cn(
                      "block w-full text-left font-heading text-[15px] font-normal leading-snug text-foreground",
                      done && "text-muted-foreground line-through",
                    )}
                  >
                    {task.text || "Untitled task"}
                  </button>
                )}
              </motion.div>
            </SheetTitle>

            {/* Pill row — due/overdue + status, so state reads in under a second. */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {task.dueLabel ? (
                <motion.span
                  animate={
                    rescheduled
                      ? { backgroundColor: "color-mix(in srgb, var(--primary) 15%, transparent)" }
                      : {}
                  }
                  transition={{ duration: 0.45 }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                    DUE_TONE[task.bucket],
                  )}
                >
                  <CalendarClock className="size-3" />
                  {task.bucket === "overdue" ? `Overdue · ${task.dueLabel}` : task.dueLabel}
                </motion.span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <CalendarClock className="size-3" /> No due date
                </span>
              )}
              {done && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CircleCheck className="size-3" /> Done
                </span>
              )}
              {canceled && (
                <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Canceled
                </span>
              )}
            </div>

            {/* The raise stake, promoted up under the hero pills. */}
            {showsRoundContext && (
              <p className="flex items-center gap-1.5 pt-0.5 text-xs font-medium text-primary">
                <Sparkles className="size-3.5" /> Advancing your {activeRoundName}
              </p>
            )}
          </SheetHeader>
        </motion.div>

        <div className="flex flex-col gap-4 px-4 py-2">
          {/* Agent's pending move on this task — approve "due Thu" / "mark done"
              in place, with a one-glance old→new diff. */}
          {proposal && (
            <motion.div variants={riseVariants}>
              <AgentProposalBanner
                summary={proposal.diff ? `Claude suggests: ${proposal.diff}` : proposal.summary}
                pending={proposalAction.pending}
                onApprove={() =>
                  proposalAction.run(() =>
                    approveTaskProposal(proposal.id).then((r) => {
                      if (r.ok) {
                        pulseCelebrate();
                        onMutated();
                      }
                      return r;
                    }),
                  )
                }
                onReject={() =>
                  proposalAction.run(() =>
                    dismissTaskProposal(proposal.id).then((r) => {
                      if (r.ok) onMutated();
                      return r;
                    }),
                  )
                }
              />
              {proposalAction.error && (
                <p className="mt-1 px-1 text-[11px] text-rose-600 dark:text-rose-400">
                  Couldn&apos;t apply — {proposalAction.error}
                </p>
              )}
            </motion.div>
          )}

          {/* Secondary actions — pin / reschedule live here; the primary loop
              (Mark done + Schedule) is pinned to the footer. */}
          <motion.div variants={riseVariants} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <SnoozePopover
                dueAt={task.dueAt}
                onPick={(d) => run(() => rescheduleTask(task.id, d), pulseReschedule)}
                align="start"
              >
                <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={pending}>
                  <CalendarClock className="size-3.5" />
                  {task.dueLabel ? "Reschedule" : "Set due date"}
                </Button>
              </SnoozePopover>
              <Button
                size="sm"
                variant="outline"
                className={cn("h-8 gap-1.5", task.pinned && "border-primary/50 text-primary")}
                disabled={pending}
                onClick={() => run(() => setTaskPinned(task.id, !task.pinned))}
              >
                <Pin className={cn("size-3.5", task.pinned && "fill-primary")} />
                {task.pinned ? "Pinned" : "Pin"}
              </Button>
            </div>
            {actionError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">{actionError}</p>
            )}
          </motion.div>

          {/* Relational block — what this task moves on the raise. */}
          <motion.div
            variants={riseVariants}
            className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3"
          >
            <p className="text-xs font-medium text-muted-foreground">Connected to</p>
            <div className="flex items-center gap-2">
              <Select
                value={task.investorId != null ? String(task.investorId) : "none"}
                onValueChange={(v) =>
                  run(() => updateTask(task.id, { investorId: v === "none" ? null : Number(v) }))
                }
              >
                <SelectTrigger className="h-8 flex-1 text-sm">
                  <SelectValue placeholder="No investor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No investor</SelectItem>
                  {investors.map((inv) => (
                    <SelectItem key={inv.id} value={String(inv.id)}>
                      {inv.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {task.investorId != null && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
                  onClick={() => onOpenInvestor(task.investorId!)}
                >
                  <ExternalLink className="size-3.5" /> Open
                </Button>
              )}
            </div>

            {task.investorName ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <InvestorAvatarClient
                    name={task.investorName}
                    logoSrc={task.logoSrc}
                    className="h-4 w-4 rounded-[3px] text-[8px]"
                  />
                  {task.investorName}
                </span>
                {task.stageLabel && task.stageStyle && (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
                      task.stageStyle,
                    )}
                  >
                    {task.stageLabel}
                  </span>
                )}
                {task.impactLabel && (
                  <span className="text-muted-foreground tabular-nums">{task.impactLabel}</span>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Not linked to anyone yet — connect an investor to advance the raise.
              </p>
            )}

            {task.meeting && (
              <p className="text-xs text-muted-foreground">From meeting · {task.meeting.label}</p>
            )}
          </motion.div>

          {/* Notes */}
          <motion.div variants={riseVariants} className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">Notes</p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={saveNotes}
              placeholder="Context, links, what 'done' looks like…"
              rows={4}
              className="w-full resize-y rounded-md border bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-ring"
            />
          </motion.div>

          {/* Destructive / restore */}
          <motion.div
            variants={riseVariants}
            className="flex items-center justify-between border-t pt-3"
          >
            {canceled ? (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5"
                disabled={pending}
                onClick={() => run(() => restoreTask(task.id))}
              >
                <Undo2 className="size-3.5" /> Restore task
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 gap-1.5 text-muted-foreground hover:text-rose-600"
                disabled={pending}
                onClick={() => run(() => cancelTask(task.id), () => onOpenChange(false))}
              >
                <Trash2 className="size-3.5" /> Cancel task
              </Button>
            )}
          </motion.div>
        </div>

        {/* Sticky primary loop — always reachable as the body scrolls. */}
        {!canceled && (
          <SheetFooter className="mt-auto flex-row gap-2 border-t p-4">
            <Button
              size="sm"
              variant={done ? "outline" : "default"}
              className="h-9 flex-1 gap-1.5"
              disabled={pending}
              onClick={() => run(() => completeTask(task.id), pulseCelebrate)}
            >
              <span className="relative inline-flex size-4 items-center justify-center">
                <AnimatePresence mode="popLayout" initial={false}>
                  {celebrate ? (
                    <motion.span
                      key="done-pop"
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0, opacity: 0 }}
                      transition={spring.gentle}
                      className="flex items-center"
                    >
                      <Check className="size-4" />
                    </motion.span>
                  ) : (
                    <motion.span
                      key="done-idle"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="flex items-center"
                    >
                      <CircleCheck className="size-4" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              {done ? "Completed" : "Mark done"}
            </Button>
            <SnoozePopover
              dueAt={task.dueAt}
              onPick={(d) => run(() => rescheduleTask(task.id, d), pulseReschedule)}
              align="end"
            >
              <Button size="sm" variant="outline" className="h-9 gap-1.5" disabled={pending}>
                <CalendarClock className="size-3.5" /> {task.dueLabel ? "Reschedule" : "Schedule"}
              </Button>
            </SnoozePopover>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
