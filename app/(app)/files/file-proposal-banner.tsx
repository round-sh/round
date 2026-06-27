"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";

import { approveFileProposal, dismissFileProposal, type FilesActionResult } from "./actions";

/**
 * Surfaces a pending `files.patch` for the open file as an approve/dismiss
 * banner directly above its editor — the agent's edit appears next to the file
 * it touches, not buried in /agent/approvals. Approve applies the patch and
 * refreshes so the new content loads; Dismiss rejects it. A failed apply (e.g.
 * the file drifted since the edit was proposed) surfaces inline rather than
 * silently vanishing on refresh.
 */
export function FileProposalBanner({
  proposalId,
  fileName,
}: {
  proposalId: number;
  fileName: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: (id: number) => Promise<FilesActionResult>) => {
    setError(null);
    startTransition(async () => {
      const res = await action(proposalId);
      if (!res.ok) {
        setError(res.error ?? "Couldn’t apply the change.");
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-1">
      <AgentProposalBanner
        summary={`Agent rewrote ${fileName}`}
        pending={pending}
        onApprove={() => run(approveFileProposal)}
        onReject={() => run(dismissFileProposal)}
      />
      {error ? <p className="px-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
