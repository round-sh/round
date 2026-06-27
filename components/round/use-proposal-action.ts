"use client";

import * as React from "react";
import { useTransition } from "react";

/** The result shape every round proposal server action returns. */
export type ProposalActionResult = { ok: boolean; error?: string };

/**
 * The shared state machine behind an agent-proposal strip's Approve/Dismiss
 * buttons: run a server action inside a transition, track pending, and surface
 * its error inline. Each surface keeps its own layout and copy — only this
 * run/pending/error logic was identical across them.
 */
export function useProposalAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = React.useState<string | null>(null);

  // `fallback` is the inline error shown when a failed action returns no `error`
  // string of its own — let each surface keep its specific copy ("Couldn't
  // save…") instead of a generic default.
  const run = (
    action: () => Promise<ProposalActionResult>,
    fallback = "Something went wrong.",
  ) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
      if (!res.ok) setError(res.error ?? fallback);
    });

  return { pending, error, run };
}
