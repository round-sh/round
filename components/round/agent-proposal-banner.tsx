"use client";

import { useTransition } from "react";
import { motion } from "motion/react";
import { Bot, Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A pending agent move shown inline on a round surface — above the round card it
 * targets, or above the right rail for a round-wide move. The founder approves or
 * dismisses in place, so the page is propose→approve→apply, not a static editor.
 *
 * Engine-agnostic by design: it takes plain `onApprove` / `onReject` callbacks
 * and a `pending` flag, so any subpage can wire it to its own server actions.
 * Reuses the proposal-ghost-card visual language (dashed primary border,
 * primary/5 tint, Bot icon, spring entrance).
 */
export function AgentProposalBanner({
  summary,
  onApprove,
  onReject,
  pending,
  className,
}: {
  summary: string;
  onApprove: () => void | Promise<void>;
  onReject: () => void | Promise<void>;
  /** Optional external pending flag (e.g. a parent transition). */
  pending?: boolean;
  className?: string;
}) {
  const [localPending, startTransition] = useTransition();
  const busy = pending || localPending;

  const run = (fn: () => void | Promise<void>) =>
    startTransition(async () => {
      await fn();
    });

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: busy ? 0.6 : 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={spring.gentle}
      className={cn(
        "flex items-center gap-2.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2",
        className,
      )}
    >
      <Bot className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 truncate text-xs text-foreground">{summary}</p>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          disabled={busy}
          onClick={() => run(onApprove)}
        >
          <Check className="size-3" /> Approve
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 gap-1 px-2 text-xs"
          disabled={busy}
          onClick={() => run(onReject)}
        >
          <X className="size-3" /> Dismiss
        </Button>
      </div>
    </motion.div>
  );
}
