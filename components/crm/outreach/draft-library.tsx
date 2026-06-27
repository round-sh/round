"use client";

import { useRef, useState, useTransition } from "react";
import { Check, ChevronRight, Copy, PenLine, Send } from "lucide-react";

import { markDraftSent, saveDraftEdit } from "@/app/(app)/crm/outreach/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

import { kindLabel } from "./outreach-shared";
import type { SavedDraft, SavedDraftGroup } from "./types";

/** A collapsible per-investor block in the saved drafts library. */
export function DraftLibraryGroup({
  group,
  onSent,
  onOpenInvestor,
}: {
  group: SavedDraftGroup;
  onSent: () => void;
  onOpenInvestor: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const sentCount = group.drafts.filter((d) => d.status === "sent").length;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm"
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <InvestorAvatarClient
          name={group.investorName}
          logoSrc={group.logoSrc}
          className="h-5 w-5 rounded-[4px] text-[9px]"
        />
        <span className="min-w-0 flex-1 truncate text-foreground">{group.investorName}</span>
        {group.impactLabel && (
          <span className="hidden shrink-0 text-[11px] tabular-nums text-muted-foreground @lg/panel:inline">
            {group.impactLabel}
          </span>
        )}
        <span className="shrink-0 rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
          {group.drafts.length}
        </span>
        {sentCount > 0 && (
          <span className="shrink-0 text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
            {sentCount} sent
          </span>
        )}
      </button>
      {open && (
        <div className="divide-y border-t bg-muted/20">
          {group.drafts.map((d) => (
            <DraftRow key={d.id} draft={d} onSent={onSent} onOpenInvestor={() => onOpenInvestor(group.investorId)} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One saved draft row: kind / subject / status + Copy and Mark sent. The pencil
 * opens an in-place editor for BOTH subject and body (the final tweak before the
 * founder copies it into their mail client), saved via saveDraftEdit.
 */
function DraftRow({
  draft,
  onSent,
  onOpenInvestor,
}: {
  draft: SavedDraft;
  onSent: () => void;
  onOpenInvestor: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(draft.subject ?? "");
  const [body, setBody] = useState(draft.body ?? "");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const isSent = draft.status === "sent";

  const copy = () => {
    const text = [draft.subject, draft.body].filter(Boolean).join("\n\n");
    void copyToClipboard(text);
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const startEdit = () => {
    setSubject(draft.subject ?? "");
    setBody(draft.body ?? "");
    setEditing(true);
  };

  const saveEdit = () => {
    setEditing(false);
    const nextSubject = subject.trim();
    const nextBody = body.trim();
    if (nextSubject === (draft.subject ?? "") && nextBody === (draft.body ?? "")) return;
    startTransition(async () => {
      const res = await saveDraftEdit(draft.id, { subject: nextSubject, body: nextBody });
      if (res.ok) onSent();
    });
  };

  const send = () =>
    startTransition(async () => {
      const res = await markDraftSent(draft.id);
      if (res.ok) onSent();
    });

  // Expanded editor: subject + body in place (Esc cancels, ⌘/Ctrl+Enter saves).
  if (editing) {
    return (
      <div className="flex flex-col gap-1.5 px-4 py-2.5 pl-10 text-sm">
        <input
          autoFocus
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
          }}
          placeholder="Subject line"
          className="h-7 rounded-md border bg-background px-2 text-sm font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveEdit();
          }}
          rows={Math.min(14, Math.max(4, body.split("\n").length + 1))}
          placeholder="Email body"
          className="resize-y rounded-md border bg-background px-2 py-1.5 text-sm leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <div className="flex items-center gap-2">
          <Button size="sm" className="h-7 gap-1.5 px-2.5 text-xs" disabled={pending} onClick={saveEdit}>
            <Check className="size-3" /> Save
          </Button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 px-4 py-2 pl-10 text-sm">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <button
          type="button"
          onClick={onOpenInvestor}
          className="truncate text-left text-foreground hover:underline"
          title={draft.subject ?? kindLabel(draft.kind)}
        >
          {draft.subject || kindLabel(draft.kind)}
        </button>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>{kindLabel(draft.kind)}</span>
          {isSent && (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <Check className="size-3" /> Sent
            </span>
          )}
        </span>
      </div>
      {!isSent && (
        <button
          type="button"
          onClick={startEdit}
          aria-label="Edit draft"
          title="Edit draft"
          className="shrink-0 rounded-md p-1.5 text-muted-foreground/70 hover:bg-muted hover:text-foreground"
        >
          <PenLine className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={copy}
        aria-label="Copy draft"
        title="Copy draft"
        className="shrink-0 rounded-md p-1.5 text-muted-foreground/70 hover:bg-muted hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      </button>
      {!isSent && (
        <Button
          size="sm"
          variant="outline"
          className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
          disabled={pending}
          onClick={send}
        >
          <Send className="size-3" /> Mark sent
        </Button>
      )}
    </div>
  );
}
