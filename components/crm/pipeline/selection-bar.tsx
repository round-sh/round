"use client";

import { useTransition } from "react";
import { ArrowRight, PenLine, X } from "lucide-react";

import { createAgentAskProposal } from "@/app/(app)/crm/pipeline/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { agentAskForStatus, type StageGroup } from "@/lib/crm/stages";

import type { Notice } from "./notice-bar";
import type { PipelineCard } from "./types";

/**
 * Bulk actions for cmd/ctrl-clicked cards: move the batch to a status, or
 * delegate the batch to the agent (one proposal per investor, stage-aware).
 * Replaces the notice bar slot while a selection exists; Esc clears.
 */
export function SelectionBar({
  count,
  cards,
  groups,
  onMove,
  onClear,
  onNotice,
}: {
  count: number;
  cards: PipelineCard[];
  groups: StageGroup[];
  onMove: (status: string) => void;
  onClear: () => void;
  onNotice: (notice: Notice) => void;
}) {
  const [pending, startTransition] = useTransition();
  const statuses = groups.flatMap((g) => g.statuses);

  function askAgent() {
    const targets = [...cards];
    onClear();
    startTransition(async () => {
      let queued = 0;
      for (const card of targets) {
        const { ask } = agentAskForStatus(card.status);
        const res = await createAgentAskProposal(card.id, ask);
        if (res.ok) queued += 1;
      }
      onNotice({
        tone: "default",
        text: `Queued ${queued} agent draft${queued === 1 ? "" : "s"} — review in Approvals.`,
      });
    });
  }

  return (
    <div className="absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-primary/40 bg-card px-3 py-2 text-sm shadow-lg">
      <span className="font-medium tabular-nums">{count} selected</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" className="h-7 gap-1.5">
            <ArrowRight className="size-3.5" /> Move to
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          {statuses.map((s) => (
            <DropdownMenuItem key={s} onSelect={() => onMove(s)}>
              {s}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" variant="outline" className="h-7 gap-1.5" disabled={pending} onClick={askAgent}>
        <PenLine className="size-3.5" /> Ask agent to draft outreach
      </Button>
      <Button size="sm" variant="ghost" className="h-7 gap-1" onClick={onClear}>
        <X className="size-3.5" /> Clear
      </Button>
    </div>
  );
}
