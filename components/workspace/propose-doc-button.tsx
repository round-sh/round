"use client";

import * as React from "react";
import { Check, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { proposeDataRoomDoc } from "@/app/(app)/files/actions";

/**
 * "Ask agent to draft" on an empty data-room section. Clicking queues a
 * `files.patch` proposal (propose-only — nothing hits disk) and flips to a
 * "Proposed — approve it in the document pane" confirmation, wiring the data
 * room into the same propose→approve→apply loop as pipeline/setup.
 */
export function ProposeDocButton({ section }: { section: string }) {
  const { pending, error, run } = useProposalAction();
  const [proposed, setProposed] = React.useState(false);

  if (proposed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-primary">
        <Check className="size-3.5" />
        Proposed — approve it in the document pane
      </span>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 gap-1.5 px-2.5 text-xs"
        disabled={pending}
        onClick={() =>
          run(async () => {
            const res = await proposeDataRoomDoc(section);
            if (res.ok) setProposed(true);
            return res;
          })
        }
      >
        <Sparkles className="size-3.5" />
        Ask agent to draft
      </Button>
      {error ? <span className="text-[11px] text-destructive">{error}</span> : null}
    </div>
  );
}
