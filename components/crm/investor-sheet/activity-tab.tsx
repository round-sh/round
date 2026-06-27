"use client";

import { motion } from "motion/react";
import {
  CalendarDays,
  CheckSquare,
  Mail,
  MessageCircleWarning,
  PenLine,
  Square,
  type LucideIcon,
} from "lucide-react";

import { riseVariants, staggerContainer } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { FieldLabel } from "./_field";
import type { InvestorDetail } from "./investor-sheet";

type ItemKind = "meeting" | "email" | "task-done" | "task" | "draft" | "objection";

type TimelineItem = {
  key: string;
  date: string | null;
  kind: ItemKind;
  label: string;
  text: string;
};

/** Per-kind icon + chip tint, so the timeline reads at a glance. */
const KIND_STYLE: Record<ItemKind, { icon: LucideIcon; chip: string }> = {
  meeting: { icon: CalendarDays, chip: "bg-primary/10 text-primary" },
  email: { icon: Mail, chip: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  "task-done": { icon: CheckSquare, chip: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  task: { icon: Square, chip: "bg-muted text-muted-foreground" },
  draft: { icon: PenLine, chip: "bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  objection: { icon: MessageCircleWarning, chip: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
};

function buildTimeline(detail: InvestorDetail): TimelineItem[] {
  const items: TimelineItem[] = [
    ...detail.meetings.map((m) => ({
      key: `meeting-${m.id}`,
      date: m.date ?? m.createdAt,
      kind: "meeting" as const,
      // Synced meetings carry their origin so a Granola note, Cal.com booking,
      // Google Calendar event, or MatCap first meeting reads differently from a
      // hand-logged meeting at a glance.
      label:
        m.source === "granola"
          ? "Meeting · granola"
          : m.source === "calcom"
            ? "Meeting · cal.com"
            : m.source === "gcal"
              ? "Meeting · gcal"
              : m.source === "matcap"
                ? "Meeting · matcap"
                : "Meeting",
      text: [m.title, m.summary].filter(Boolean).join(" — ") || "Meeting logged",
    })),
    ...detail.communications.map((c) => ({
      key: `email-${c.id}`,
      date: c.date ?? c.createdAt,
      kind: "email" as const,
      // Direction reads at a glance; synced activity carries its connector origin.
      // A MatCap intro is contact activity (not a meeting), shown as its own line.
      label:
        c.source === "matcap"
          ? "Intro · matcap"
          : c.source === "gmail"
            ? c.direction === "outbound"
              ? "Email sent · gmail"
              : "Email · gmail"
            : c.direction === "outbound"
              ? "Email sent"
              : "Email",
      text: [c.subject, c.snippet].filter(Boolean).join(" — ") || "Intro logged",
    })),
    ...detail.tasks
      .filter((t) => t.status !== "canceled") // archived tasks are hidden, like on the board
      .map((t) => ({
        key: `task-${t.id}`,
        date: t.dueAt ?? t.createdAt,
        kind: (t.status === "done" ? "task-done" : "task") as ItemKind,
        label: t.status === "done" ? "Task done" : "Task",
        text: t.text,
      })),
    ...detail.drafts.map((d) => ({
      key: `draft-${d.id}`,
      date: d.createdAt,
      kind: "draft" as const,
      label: "Draft",
      text: [d.kind, d.subject].filter(Boolean).join(": ") || "Outreach draft",
    })),
    ...detail.objections.map((o) => ({
      key: `objection-${o.id}`,
      date: o.createdAt,
      kind: "objection" as const,
      label: "Objection",
      text: [o.category, o.detail].filter(Boolean).join(" — ") || "Objection",
    })),
  ];
  return items.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** Sentence-case bucket header for a date ("Today" / "Tomorrow" / "Apr 2026"). */
function dateHeader(iso: string | null): string {
  if (!iso) return "Undated";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Undated";
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  // Items carry due dates that can be in the future (a task due tomorrow); give
  // the near-future the same relative treatment as the near-past.
  if (dayDiff === -1) return "Tomorrow";
  if (Math.abs(dayDiff) < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

/** Merged chronological history: meetings, tasks, outreach drafts, objections. */
export function ActivityTab({ detail }: { detail: InvestorDetail }) {
  const timeline = buildTimeline(detail);

  if (timeline.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <MessageCircleWarning className="size-5" />
        </span>
        <p className="text-sm text-foreground">Nothing logged yet</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Log a meeting or task from the Profile tab and it shows up here.
        </p>
      </div>
    );
  }

  // Group consecutive items under their date header — the list is already
  // sorted newest-first, so a header opens each new bucket.
  const groups: { header: string; items: TimelineItem[] }[] = [];
  for (const item of timeline) {
    const header = dateHeader(item.date);
    const last = groups[groups.length - 1];
    if (last && last.header === header) last.items.push(item);
    else groups.push({ header, items: [item] });
  }

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-4"
    >
      {groups.map((group) => (
        <motion.div key={group.header} variants={riseVariants} className="flex flex-col gap-2">
          <FieldLabel>{group.header}</FieldLabel>
          {/* The connective rail: a thin left border the icon dots overlap. */}
          <motion.ul
            variants={staggerContainer}
            className="relative ml-3 flex flex-col gap-3 border-l pl-5"
          >
            {group.items.map((item) => {
              const { icon: Icon, chip } = KIND_STYLE[item.kind];
              return (
                <motion.li key={item.key} variants={riseVariants} className="relative flex flex-col gap-0.5">
                  <span
                    className={cn(
                      "absolute -left-[2.05rem] top-0 flex size-6 items-center justify-center rounded-full ring-4 ring-background",
                      chip,
                    )}
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <div className="flex items-baseline justify-between gap-2">
                    <FieldLabel>{item.label}</FieldLabel>
                    {item.date && (
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {item.date.slice(0, 10)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-foreground">{item.text}</p>
                </motion.li>
              );
            })}
          </motion.ul>
        </motion.div>
      ))}
    </motion.div>
  );
}
