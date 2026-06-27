"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";
import { Sparkles, X } from "lucide-react";

import { createOutreachProposal } from "@/app/(app)/crm/outreach/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import type { OutreachSignal } from "@/lib/crm/outreach-signals";
import { cn } from "@/lib/utils";

/** One owed-outreach signal — label + impact chip + "Draft with agent". */
export function OwedRow({
  signal,
  onDrafted,
  onDismiss,
  onOpenInvestor,
}: {
  signal: OutreachSignal;
  onDrafted: () => void;
  onDismiss: () => void;
  onOpenInvestor: (id: number) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const recipients = signal.recipients ?? [];
  // Default to the primary person (recipients arrive primary-first), else firm-level.
  const [recipientId, setRecipientId] = useState<number | "">(recipients[0]?.id ?? "");

  const draft = () =>
    startTransition(async () => {
      setError(null);
      const res = await createOutreachProposal(
        signal.investorId,
        signal.ask,
        recipientId === "" ? undefined : recipientId,
      );
      if (res.ok) onDrafted();
      else setError(res.error ?? "Couldn't draft — try again.");
    });

  return (
    <motion.div
      layout
      exit={{ opacity: 0, height: 0, overflow: "hidden" }}
      className="flex items-center gap-2.5 px-4 py-2.5 text-sm"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-foreground" title={signal.label}>
          {signal.label}
        </span>
        <span className="truncate text-[11px] text-muted-foreground">
          {error ? <span className="text-rose-600 dark:text-rose-400">{error}</span> : signal.reason}
        </span>
      </div>
      {signal.impactLabel && (
        <button
          type="button"
          onClick={() => onOpenInvestor(signal.investorId)}
          className="hidden shrink-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground @lg/panel:inline-flex"
        >
          <InvestorAvatarClient
            name={signal.investorName}
            logoSrc={signal.logoSrc}
            className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
          />
          {signal.impactLabel}
        </button>
      )}
      {recipients.length > 0 && signal.ask !== "diligence-prep" && (
        <select
          value={recipientId}
          onChange={(e) => setRecipientId(e.target.value === "" ? "" : Number(e.target.value))}
          aria-label="Recipient"
          className="hidden h-7 shrink-0 rounded-md border bg-background px-1.5 text-xs text-foreground @lg/panel:block"
          title="Who to address the email to"
        >
          {recipients.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
          <option value="">Whole firm</option>
        </select>
      )}
      <Button
        size="sm"
        className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
        disabled={pending}
        onClick={draft}
      >
        <Sparkles className={cn("size-3", pending && "animate-pulse")} />
        {pending ? "Drafting…" : "Draft with agent"}
      </Button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 rounded-md p-1 text-muted-foreground/60 hover:bg-muted hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </motion.div>
  );
}
