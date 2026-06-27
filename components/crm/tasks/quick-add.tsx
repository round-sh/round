"use client";

import { useMemo, useState, type RefObject } from "react";
import { CalendarPlus, PenLine, Plus, UserPlus, X } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { dueLabel as fmtDueLabel } from "@/lib/crm/dates";
import { parseTaskInput } from "@/lib/crm/parse-task-input";
import { cn } from "@/lib/utils";

import { SnoozePopover } from "./snooze-popover";
import type { InvestorOption } from "./task-sheet";

/**
 * One calm input that does the work of a form. Natural language is parsed live
 * ("follow up with Sequoia friday" → linked + dated); detected bits surface as
 * removable chips, and the secondary date/investor controls only appear once the
 * founder starts typing — so the resting state is just a prompt, not a mini-form.
 */
export function QuickAdd({
  investors,
  inputRef,
  onAdd,
}: {
  investors: InvestorOption[];
  inputRef?: RefObject<HTMLInputElement | null>;
  onAdd: (input: { text: string; investorId: number | null; dueAt: string | null }) => void;
}) {
  const [text, setText] = useState("");
  // `undefined` = defer to the parsed value; an explicit value overrides it.
  const [dueOverride, setDueOverride] = useState<string | null | undefined>(undefined);
  const [investorOverride, setInvestorOverride] = useState<number | null | undefined>(undefined);

  const parsed = useMemo(() => parseTaskInput(text, investors), [text, investors]);
  const dueAt = dueOverride !== undefined ? dueOverride : parsed.dueAt;
  const investorId = investorOverride !== undefined ? investorOverride : parsed.investorId;
  const investor = investorId != null ? investors.find((i) => i.id === investorId) ?? null : null;

  const active = text.trim().length > 0;

  function reset() {
    setText("");
    setDueOverride(undefined);
    setInvestorOverride(undefined);
  }

  function submit() {
    if (!parsed.text.trim()) return;
    onAdd({ text: parsed.text.trim(), investorId, dueAt });
    reset();
  }

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex items-center gap-2 px-3 py-2">
        <PenLine className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
        <Input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") reset();
          }}
          placeholder="Add a task… try “follow up with Sequoia friday”"
          className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
        />
        {!active && (
          <kbd className="hidden shrink-0 rounded border bg-muted px-1.5 text-[11px] font-medium text-muted-foreground/70 @md/panel:inline">
            c
          </kbd>
        )}
        <Button size="sm" className="h-8 shrink-0" disabled={!parsed.text.trim()} onClick={submit}>
          <Plus className="size-3.5" /> Add
        </Button>
      </div>

      {active && (
        <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
          {/* Due date — detected chip or a ghost affordance to add one. */}
          {dueAt ? (
            <SnoozePopover dueAt={dueAt} onPick={(d) => setDueOverride(d)} align="start">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 py-0.5 pl-2 pr-1 text-xs font-medium text-amber-700 dark:text-amber-300"
              >
                <CalendarPlus className="size-3" />
                {fmtDueLabel(dueAt, new Date())}
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="Clear due date"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDueOverride(null);
                  }}
                  className="rounded-full p-0.5 hover:bg-amber-500/20"
                >
                  <X className="size-3" />
                </span>
              </button>
            </SnoozePopover>
          ) : (
            <SnoozePopover dueAt={null} onPick={(d) => setDueOverride(d)} align="start">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              >
                <CalendarPlus className="size-3" /> Add date
              </button>
            </SnoozePopover>
          )}

          {/* Investor — detected chip or a ghost affordance to link one. */}
          {investor ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted py-0.5 pl-1.5 pr-1 text-xs text-foreground">
              <InvestorAvatarClient
                name={investor.name}
                logoSrc={investor.logoSrc}
                className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
              />
              {investor.name}
              <button
                type="button"
                aria-label="Unlink investor"
                onClick={() => setInvestorOverride(null)}
                className="rounded-full p-0.5 hover:bg-foreground/10"
              >
                <X className="size-3" />
              </button>
            </span>
          ) : (
            <InvestorPicker investors={investors} onPick={(id) => setInvestorOverride(id)} />
          )}

          <span className="ml-auto text-[11px] text-muted-foreground">
            ↵ to add · esc to clear
          </span>
        </div>
      )}
    </div>
  );
}

/** Compact searchable-ish investor picker revealed from a ghost chip. */
function InvestorPicker({
  investors,
  onPick,
}: {
  investors: InvestorOption[];
  onPick: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const matches = investors
    .filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 8);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-foreground/30 hover:text-foreground"
        >
          <UserPlus className="size-3" /> Link investor
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1.5">
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search investors…"
          className="mb-1 h-7 text-xs"
        />
        <div className="max-h-56 overflow-y-auto">
          {matches.map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => {
                onPick(inv.id);
                setOpen(false);
                setQ("");
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <InvestorAvatarClient
                name={inv.name}
                logoSrc={inv.logoSrc}
                className="h-4 w-4 rounded-[3px] text-[8px]"
              />
              <span className="truncate">{inv.name}</span>
            </button>
          ))}
          {matches.length === 0 && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">No matches.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
