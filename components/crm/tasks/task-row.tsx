"use client";

import { useRef } from "react";
import { motion } from "motion/react";
import { CalendarClock, Check, Circle, CircleCheck, PenLine, Pin, Trash2 } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { spring, transition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { PILL_TONE } from "./pill-tone";
import { SnoozePopover } from "./snooze-popover";
import type { TaskTicket } from "./types";

/** The row-level callbacks. Grouped into one object so the row takes a single
 *  `handlers` prop instead of ~11 individual callbacks. */
export type TaskRowHandlers = {
  onActivate?: () => void;
  onToggle: () => void;
  onOpen: () => void;
  onOpenInvestor: (id: number) => void;
  onStartEdit?: () => void;
  onSaveText: (task: TaskTicket, text: string) => void;
  onCancelEdit?: () => void;
  onReschedule: (task: TaskTicket, dueAt: string | null) => void;
  onPin: (task: TaskTicket) => void;
  onCancel: (task: TaskTicket) => void;
};

export function TaskRow({
  task,
  done,
  active,
  editing,
  completing,
  hideStage,
  handlers,
}: {
  task: TaskTicket;
  done?: boolean;
  active?: boolean;
  editing?: boolean;
  completing?: boolean;
  hideStage?: boolean;
  handlers: TaskRowHandlers;
}) {
  const {
    onActivate,
    onToggle,
    onOpen,
    onOpenInvestor,
    onStartEdit,
    onSaveText,
    onCancelEdit,
    onReschedule,
    onPin,
    onCancel,
  } = handlers;
  const editRef = useRef<HTMLInputElement>(null);
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  const checked = done || completing;
  return (
    <motion.div
      layout
      transition={spring.soft}
      exit={{
        opacity: 0,
        height: 0,
        marginTop: 0,
        paddingTop: 0,
        paddingBottom: 0,
        overflow: "hidden",
        transition: transition.exit,
      }}
      role="button"
      tabIndex={done ? -1 : 0}
      aria-label={task.text}
      aria-current={active ? "true" : undefined}
      onClick={onOpen}
      onMouseEnter={onActivate}
      onFocus={onActivate}
      onKeyDown={(e) => {
        // Only the row's own focus opens it; nested controls keep their keys.
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "group/row relative flex cursor-pointer items-center gap-2 py-2 pl-3 pr-3 text-sm",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        task.pinned && !done ? "border-l-2 border-primary pl-2.5" : "",
        active ? "bg-muted/60" : "hover:bg-muted/40",
      )}
    >
      <button
        type="button"
        data-completing={completing ? "" : undefined}
        onClick={(e) => {
          stop(e);
          onToggle();
        }}
        aria-label={done ? "Reopen task" : "Mark task done"}
        className="relative shrink-0 text-muted-foreground/50 transition-transform active:scale-90 hover:text-emerald-600"
      >
        {checked ? (
          <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <>
            <Circle className="size-4 group-hover/row:opacity-0" />
            <Check className="absolute inset-0 size-4 opacity-0 text-emerald-600 group-hover/row:opacity-100" />
          </>
        )}
      </button>

      {editing ? (
        <input
          ref={editRef}
          autoFocus
          defaultValue={task.text}
          onClick={stop}
          onBlur={(e) => onSaveText(task, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSaveText(task, e.currentTarget.value);
            if (e.key === "Escape") onCancelEdit?.();
          }}
          className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      ) : (
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            done ? "text-muted-foreground line-through" : "text-foreground",
          )}
          title={task.text}
        >
          {task.text}
        </span>
      )}

      {task.investorName && (
        <button
          type="button"
          onClick={(e) => {
            stop(e);
            if (task.investorId != null) onOpenInvestor(task.investorId);
          }}
          className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground @xl/panel:inline-flex"
        >
          <InvestorAvatarClient
            name={task.investorName}
            logoSrc={task.logoSrc}
            className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
          />
          <span className="max-w-[120px] truncate">{task.investorName}</span>
        </button>
      )}

      {task.stageLabel && !done && !hideStage && (
        <span className="hidden shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground @2xl/panel:inline-flex">
          {task.stageLabel}
        </span>
      )}

      {task.dueLabel && (
        <span
          className={cn(
            "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
            done ? "bg-muted text-muted-foreground" : PILL_TONE[task.bucket],
          )}
        >
          {task.dueLabel}
        </span>
      )}

      {/* Hover/active actions — overlaid at the right edge so they never reserve
          layout width or push the task text. */}
      {!done && !editing && (
        <div
          className={cn(
            "absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-md border bg-card px-0.5 py-0.5 shadow-sm transition-opacity",
            active ? "opacity-100" : "opacity-0 group-hover/row:opacity-100",
          )}
        >
          <RowAction
            label="Edit (e)"
            tabIndex={active ? 0 : -1}
            onClick={(e) => { stop(e); onStartEdit?.(); }}
          >
            <PenLine className="size-3.5" />
          </RowAction>
          <SnoozePopover dueAt={task.dueAt} onPick={(d) => onReschedule(task, d)}>
            <button
              type="button"
              onClick={stop}
              tabIndex={active ? 0 : -1}
              aria-label="Reschedule (t)"
              title="Reschedule (t)"
              className="rounded p-1 text-muted-foreground/70 hover:bg-muted hover:text-foreground"
            >
              <CalendarClock className="size-3.5" />
            </button>
          </SnoozePopover>
          <RowAction
            label={task.pinned ? "Unpin (p)" : "Pin (p)"}
            tabIndex={active ? 0 : -1}
            onClick={(e) => { stop(e); onPin(task); }}
            className={task.pinned ? "text-primary" : undefined}
          >
            <Pin className={cn("size-3.5", task.pinned && "fill-primary")} />
          </RowAction>
          <RowAction
            label="Cancel task"
            danger
            tabIndex={active ? 0 : -1}
            onClick={(e) => { stop(e); onCancel(task); }}
          >
            <Trash2 className="size-3.5" />
          </RowAction>
        </div>
      )}
    </motion.div>
  );
}

function RowAction({
  label,
  onClick,
  children,
  className,
  danger,
  tabIndex,
}: {
  label: string;
  onClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
  className?: string;
  danger?: boolean;
  tabIndex?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={tabIndex}
      aria-label={label}
      title={label}
      className={cn(
        "rounded p-1 text-muted-foreground/70 hover:bg-muted",
        danger ? "hover:text-rose-600" : "hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}
