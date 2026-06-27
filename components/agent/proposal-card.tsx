"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Bot, Check, RotateCcw, TriangleAlert, X } from "lucide-react";

import { PatchReview } from "@/components/workspace/patch-review";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { preview } from "@/lib/agent/format";
import { isIrreversibleKind } from "@/lib/agent/proposal-payloads";
import type {
  FilesPatchPayload,
  ProposalChange,
  ProposalProvenance,
  ProposalView,
} from "@/lib/agent/proposals";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Human label + tone for a provenance chip ("synced from Granola", …). */
const PROVENANCE_LABEL: Record<NonNullable<ProposalProvenance>, string> = {
  granola: "synced from Granola",
  calcom: "synced from Cal.com",
  gcal: "synced from Google Calendar",
  matcap: "synced from MatCap",
  gmail: "synced from Gmail",
  exa: "enriched via Exa",
  claude: "drafted by Claude Code",
};

/** A small sentence-case chip used for kind / provenance / reversibility. */
function Chip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Shared before→after field diff (investors.update / round.* / spend.* /
 * tasks.update). One row per changed field: old value, an arrow, the new value
 * emphasized. Uses the same `preview()` renderer as the enrichment review dialog
 * so the two surfaces read identically. Flagged rows (founder-data overwrites)
 * carry an amber chip.
 */
export function FieldDiff({ fields }: { fields: ProposalChange[] }) {
  return (
    <div className="flex flex-col gap-1">
      {fields.map((f) => (
        <div
          key={f.field}
          className="flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/40"
        >
          <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground">{f.field}</span>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="truncate" title={f.before}>
              {preview(f.before)}
            </span>
            <ArrowRight className="size-3 shrink-0" />
            <span className="truncate font-medium text-foreground" title={f.after}>
              {preview(f.after)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Parse a `files.patch` payload, or null if malformed. */
function parseFilesPatch(payload: string): FilesPatchPayload | null {
  try {
    const p = JSON.parse(payload) as FilesPatchPayload;
    if (typeof p?.path === "string" && typeof p?.proposedContent === "string") {
      return { path: p.path, baseContent: p.baseContent ?? "", proposedContent: p.proposedContent };
    }
  } catch {
    /* fall through */
  }
  return null;
}

/** Pull the note markdown out of a `meeting.create` payload for a preview block. */
function parseMeetingNote(
  payload: string,
): { noteContent: string; filePath: string | null } | null {
  try {
    const parsed = JSON.parse(payload) as { meeting?: Record<string, unknown> };
    const meeting = parsed.meeting;
    if (!meeting || typeof meeting.noteContent !== "string") return null;
    return {
      noteContent: meeting.noteContent,
      filePath: typeof meeting.filePath === "string" ? meeting.filePath : null,
    };
  } catch {
    return null;
  }
}

/** Pull the editable outreach body out of an `outreach.draft` payload. */
function parseDraftBody(payload: string): { subject: string | null; body: string } | null {
  try {
    const parsed = JSON.parse(payload) as { draft?: Record<string, unknown> };
    const draft = parsed.draft;
    if (!draft) return null;
    return {
      subject: typeof draft.subject === "string" ? draft.subject : null,
      body: typeof draft.body === "string" ? draft.body : "",
    };
  } catch {
    return null;
  }
}

/** A last-resort compact key/value table — never a raw-JSON dump. */
function FallbackTable({ payload }: { payload: string }) {
  let entries: [string, string][] = [];
  try {
    const obj = JSON.parse(payload) as Record<string, unknown>;
    const flat = (obj.meeting ?? obj.task ?? obj.investor ?? obj.objection ?? obj) as Record<
      string,
      unknown
    >;
    entries = Object.entries(flat)
      .filter(([, v]) => v != null && typeof v !== "object")
      .map(([k, v]) => [k, String(v)]);
  } catch {
    entries = [];
  }
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md border bg-muted/30 p-3">
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-start gap-2.5 text-xs">
          <span className="w-28 shrink-0 font-medium text-muted-foreground">{k}</span>
          <span className="min-w-0 flex-1 truncate text-foreground" title={v}>
            {preview(v)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The kind-keyed diff body for a proposal — the registry that keeps adding kinds O(1). */
function ProposalBody({ view }: { view: ProposalView }) {
  if (view.kind === "files.patch") {
    const patch = parseFilesPatch(view.payload);
    if (patch) {
      return (
        <PatchReview
          proposalId={view.id}
          path={patch.path}
          baseContent={patch.baseContent}
          proposedContent={patch.proposedContent}
        />
      );
    }
    return <FallbackTable payload={view.payload} />;
  }

  if (view.changes.length > 0) {
    return <FieldDiff fields={view.changes} />;
  }

  if (view.kind === "meeting.create") {
    const note = parseMeetingNote(view.payload);
    return (
      <div className="flex flex-col gap-2">
        <FallbackTable payload={view.payload} />
        {note && (
          <details className="rounded-md border bg-muted/30">
            <summary className="cursor-pointer p-3 text-xs font-medium text-muted-foreground">
              Meeting note{note.filePath ? ` — ${note.filePath}` : ""} (written on approval)
            </summary>
            <pre className="overflow-x-auto whitespace-pre-wrap p-3 pt-0 text-xs text-muted-foreground">
              <code>{note.noteContent}</code>
            </pre>
          </details>
        )}
      </div>
    );
  }

  if (view.kind === "outreach.draft") {
    const draft = parseDraftBody(view.payload);
    return (
      <div className="flex flex-col gap-2">
        {draft?.subject && (
          <p className="text-xs text-muted-foreground">
            <span className="font-medium">Subject:</span> {draft.subject}
          </p>
        )}
        <div className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm text-foreground">
          {draft?.body ? (
            draft.body
          ) : (
            <span className="text-muted-foreground">Your agent writes the body when you approve this.</span>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">
          Approve to draft it, then edit and send from your terminal — the wording here applies as-is.
        </p>
      </div>
    );
  }

  return <FallbackTable payload={view.payload} />;
}

/**
 * One pending agent move, rendered in the warm proposal language from
 * AgentProposalBanner / the ghost cards (rounded-xl, dashed primary border,
 * primary/5 tint, Bot icon, spring entrance/exit keyed on id). Header carries
 * the summary (Inter — never font-heading, honoring the Cal-Sans-400 guard), a
 * kind chip, a provenance chip, an amber drift chip, and a reversibility chip.
 * Body is the kind-keyed diff registry; footer is the impact line + Approve /
 * Reject, with an explicit confirm gating irreversible kinds.
 */
export function ProposalCard({
  view,
  selected,
  focused,
  busy,
  onSelect,
  onApprove,
  onReject,
  onFocus,
}: {
  view: ProposalView;
  selected: boolean;
  focused: boolean;
  busy: boolean;
  onSelect: (next: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onFocus: () => void;
}) {
  const irreversible = isIrreversibleKind(view.kind);
  const [confirming, setConfirming] = useState(false);
  const isFilePatch = view.kind === "files.patch";

  function approve() {
    if (irreversible && !confirming) {
      setConfirming(true);
      return;
    }
    onApprove();
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: busy ? 0.5 : 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={spring.gentle}
      role="listitem"
      tabIndex={focused ? 0 : -1}
      onFocus={onFocus}
      aria-busy={busy}
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-4 outline-none",
        focused && "ring-2 ring-ring",
      )}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={(e) => onSelect(e.target.checked)}
          className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--primary)]"
          aria-label={`Select ${view.summary}`}
        />
        <Bot className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-sm text-foreground">{view.summary}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip className="bg-secondary text-secondary-foreground">{view.kindLabel}</Chip>
            {view.provenance && (
              <Chip className="bg-primary/10 text-primary">{PROVENANCE_LABEL[view.provenance]}</Chip>
            )}
            {view.drift && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex cursor-help items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <TriangleAlert className="size-3" /> changed since proposed
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  This changed after the agent proposed it — double-check before approving.
                </TooltipContent>
              </Tooltip>
            )}
            {view.duplicateOf && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex cursor-help items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <TriangleAlert className="size-3" /> possible duplicate of {view.duplicateOf.name}
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  Looks like “{view.duplicateOf.name}” ({Math.round(view.duplicateOf.similarity * 100)}% name
                  match), already in your pipeline. Reject this add if it’s the same investor.
                </TooltipContent>
              </Tooltip>
            )}
            <Chip className={irreversible ? "bg-destructive/10 text-destructive" : undefined}>
              {view.reversible && !irreversible ? (
                <>
                  <RotateCcw className="size-3" /> reversible
                </>
              ) : (
                "irreversible"
              )}
            </Chip>
            <span className="text-[11px] text-muted-foreground">{view.createdAtLabel}</span>
          </div>
        </div>
      </div>

      <ProposalBody view={view} />

      {/* file.patch carries its own per-hunk Approve/Reject inside PatchReview. */}
      {!isFilePatch && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">
            {confirming ? "This can't be undone. Apply anyway?" : (view.impact ?? " ")}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" disabled={busy} aria-busy={busy} onClick={approve}>
              <Check className="size-3" /> {confirming ? "Apply anyway" : "Approve"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={confirming ? () => setConfirming(false) : onReject}
            >
              <X className="size-3" /> {confirming ? "Cancel" : "Reject"}
            </Button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
