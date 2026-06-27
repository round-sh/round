"use client";

import { useState, useTransition } from "react";
import { ChevronRight, Plus, Sparkles, X } from "lucide-react";

import { createTask } from "@/app/(app)/crm/tasks/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { TaskSuggestion } from "@/lib/crm/task-suggestions";

/**
 * The signature interconnected moment: follow-ups the system inferred from data
 * the founder already has — meetings with no follow-up, objections with no
 * queued response, advanced investors gone quiet. "Add" creates the real task
 * (founder click = approval) and the source condition then resolves, so the
 * suggestion drops off on the next load. Dismiss is per-session.
 */
export function SuggestedLane({
  suggestions,
  onAdded,
}: {
  suggestions: TaskSuggestion[];
  onAdded: () => void;
}) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  const visible = suggestions.filter((s) => !dismissed.has(s.key) && !adding.has(s.key));
  if (visible.length === 0) return null;

  function add(s: TaskSuggestion) {
    setAdding((prev) => new Set(prev).add(s.key));
    startTransition(async () => {
      await createTask({
        text: s.taskText,
        investorId: s.investorId,
        meetingId: s.meetingId,
        dueAt: s.dueAt,
      });
      onAdded();
    });
  }

  function dismiss(key: string) {
    setDismissed((prev) => new Set(prev).add(key));
  }

  return (
    <Collapsible defaultOpen className="group/section rounded-lg border bg-card">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/section:rotate-90" />
        <Sparkles className="size-3.5 text-primary" />
        <span className="text-xs font-medium text-muted-foreground">Suggested for your raise</span>
        <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
          {visible.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="divide-y border-t">
          {visible.map((s) => (
            <div
              key={s.key}
              className="flex items-center gap-2.5 px-3 py-2 text-sm"
            >
              <span className="min-w-0 flex-1 truncate text-foreground" title={s.label}>
                {s.label}
              </span>
              {s.impactLabel && (
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground @lg/panel:inline-flex">
                  <InvestorAvatarClient
                    name={s.investorName}
                    logoSrc={s.logoSrc}
                    className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
                  />
                  {s.impactLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => add(s)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Plus className="size-3" /> Add
              </button>
              <button
                type="button"
                onClick={() => dismiss(s.key)}
                aria-label="Dismiss suggestion"
                className="shrink-0 rounded-md p-1 text-muted-foreground/60 hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
