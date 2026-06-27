"use client";

import { useState } from "react";

import { useProposalAction } from "@/components/round/use-proposal-action";

import {
  regenerateOutreachDraft,
  saveProposalDraftEdit,
} from "@/app/(app)/crm/outreach/actions";

/**
 * The editable-draft state machine behind a pending outreach proposal under
 * review: a subject/body buffer that re-seeds (both fields together) from the
 * server draft whenever a regenerate hands back fresh text, dirty tracking
 * against the latest server values, and the save / regenerate run+pending+error
 * (via useProposalAction). Approve/dismiss stay in the card — they belong to a
 * separate proposal-action strip.
 */
export function useReviewDraft({
  id,
  serverSubject,
  serverBody,
  onResolved,
}: {
  id: number;
  serverSubject: string | null;
  serverBody: string | null;
  onResolved: () => void;
}) {
  // Re-seed BOTH fields whenever EITHER server value changes (after a regenerate,
  // router.refresh hands us new subject/body) so the buffer never mixes a fresh
  // subject with a stale body. Local typing doesn't move the server value, so
  // edits stick. (Adjust-state-during-render — the React docs' reset pattern.)
  const [subject, setSubject] = useState(serverSubject ?? "");
  const [body, setBody] = useState(serverBody ?? "");
  const [seed, setSeed] = useState({ subject: serverSubject, body: serverBody });
  if (seed.subject !== serverSubject || seed.body !== serverBody) {
    setSeed({ subject: serverSubject, body: serverBody });
    setSubject(serverSubject ?? "");
    setBody(serverBody ?? "");
  }
  const [instruction, setInstruction] = useState("");

  // Save + regenerate share one proposal-action machine: pending → `working`,
  // its error → `error`. This replaces the two ad-hoc startTransition handlers.
  const { pending: working, error, run } = useProposalAction();

  const dirty = subject !== (serverSubject ?? "") || body !== (serverBody ?? "");

  const revert = () => {
    setSubject(serverSubject ?? "");
    setBody(serverBody ?? "");
  };

  const save = () =>
    run(
      () =>
        saveProposalDraftEdit(id, { subject, body }).then((r) => {
          if (r.ok) onResolved();
          return r;
        }),
      "Couldn't save — try again.",
    );

  const regenerate = (instr?: string) =>
    run(
      () =>
        regenerateOutreachDraft(id, instr).then((r) => {
          if (r.ok) {
            setInstruction("");
            onResolved();
          }
          return r;
        }),
      "Couldn't regenerate — try again.",
    );

  return {
    subject,
    setSubject,
    body,
    setBody,
    instruction,
    setInstruction,
    dirty,
    working,
    error,
    revert,
    save,
    regenerate,
  };
}
