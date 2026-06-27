"use client";

import { useTransition } from "react";
import { motion } from "motion/react";
import { Bot, Check, TriangleAlert, X } from "lucide-react";

import {
  approveProposalFromBoard,
  rejectProposalFromBoard,
} from "@/app/(app)/crm/pipeline/actions";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { GhostProposal } from "./types";

/**
 * A pending agent move, shown translucent in its *target* column so the founder
 * sees where the agent wants the card to go — approve or reject without leaving
 * the board. The real card stays put in its current column until approved.
 */
export function ProposalGhostCard({
  ghost,
  onError,
}: {
  ghost: GhostProposal;
  onError: (text: string) => void;
}) {
  const [pending, startTransition] = useTransition();

  function review(action: typeof approveProposalFromBoard) {
    startTransition(async () => {
      const res = await action(ghost.proposalId);
      if (!res.ok) onError(res.error ?? "Couldn't review the proposal.");
    });
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: pending ? 0.5 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      whileHover={{ y: -1 }}
      transition={spring.gentle}
      className={cn(
        "flex flex-col gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary/5 p-2.5",
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-primary">
        <Bot className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-medium">{ghost.investorName}</span>
        {ghost.drift && (
          <Tooltip>
            <TooltipTrigger asChild>
              <TriangleAlert className="size-3.5 shrink-0 text-amber-500" />
            </TooltipTrigger>
            <TooltipContent>
              This investor changed after the agent proposed this — double-check before approving.
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{ghost.summary}</p>
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          disabled={pending}
          onClick={() => review(approveProposalFromBoard)}
        >
          <Check className="size-3" /> Approve
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 gap-1 px-2 text-xs"
          disabled={pending}
          onClick={() => review(rejectProposalFromBoard)}
        >
          <X className="size-3" /> Reject
        </Button>
        <span className="ml-auto text-[10px] text-muted-foreground">{ghost.createdAtLabel}</span>
      </div>
    </motion.div>
  );
}
