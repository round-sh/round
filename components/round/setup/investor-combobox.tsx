"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { InvestorChip } from "@/components/investors/investor-chip";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** A CRM investor the picker can link a check to. */
export type InvestorOption = { id: number; name: string; logoSrc: string | null };

const MAX_RESULTS = 8;

/**
 * Investor field for the SAFE form: a free-text input that also searches the
 * CRM. Picking a match links the check (`investorId`); typing a name that isn't
 * in the CRM keeps the text and clears the link, so off-CRM checks still work.
 */
export function InvestorCombobox({
  value,
  investorId,
  options,
  onChange,
  autoFocus,
}: {
  value: string;
  investorId: number | null;
  options: InvestorOption[];
  onChange: (next: { investor: string; investorId: number | null }) => void;
  autoFocus?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const linked = investorId != null ? options.find((o) => o.id === investorId) ?? null : null;

  const query = value.trim().toLowerCase();
  const matches = React.useMemo(() => {
    const pool = query
      ? options.filter((o) => o.name.toLowerCase().includes(query))
      : options;
    return pool.slice(0, MAX_RESULTS);
  }, [options, query]);

  // Keep the highlight in range as the list shrinks/grows while typing.
  const activeIndex = matches.length === 0 ? 0 : Math.min(active, matches.length - 1);

  const select = (opt: InvestorOption) => {
    onChange({ investor: opt.name, investorId: opt.id });
    setOpen(false);
  };

  // Drop the CRM link but keep the typed name, then refocus so the user can
  // immediately re-search or edit the text.
  const unlink = () => {
    onChange({ investor: value, investorId: null });
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && matches[activeIndex]) {
      e.preventDefault();
      select(matches[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const noMatch = query.length > 0 && matches.length === 0;

  // Linked state: the field collapses to a chip (avatar + name + unlink) so the
  // CRM object is visible and a stray keystroke can't silently drop the link.
  if (linked) {
    return (
      <div
        className={cn(
          "flex min-h-9 w-full items-center rounded-md border border-input bg-transparent px-2 py-1 shadow-xs",
          "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0",
        )}
        onKeyDown={(e) => {
          if (e.key === "Backspace" || e.key === "Delete") {
            e.preventDefault();
            unlink();
          }
        }}
      >
        <InvestorChip name={linked.name} logoSrc={linked.logoSrc} onRemove={unlink} />
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative">
          <Input
            ref={inputRef}
            autoFocus={autoFocus}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            value={value}
            placeholder="Search CRM or type a name"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onChange({ investor: e.target.value, investorId: null });
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-(--radix-popover-trigger-width) max-h-64 gap-0 overflow-y-auto p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {matches.length === 0 ? (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">
            {noMatch
              ? `Not in your CRM — "${value.trim()}" will be saved as a new name.`
              : "No investors in your CRM yet."}
          </p>
        ) : (
          matches.map((opt, i) => (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={opt.id === investorId}
              onMouseEnter={() => setActive(i)}
              onClick={() => select(opt)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                i === activeIndex ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
              )}
            >
              <InvestorAvatarClient name={opt.name} logoSrc={opt.logoSrc} />
              <span className="min-w-0 flex-1 truncate">{opt.name}</span>
              {opt.id === investorId && <Check className="size-3.5 shrink-0 text-primary" />}
            </button>
          ))
        )}
      </PopoverContent>
    </Popover>
  );
}
