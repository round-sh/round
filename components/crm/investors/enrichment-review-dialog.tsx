"use client";

import { useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Bot, Check, TriangleAlert } from "lucide-react";

import type { EnrichmentField } from "@/app/(app)/crm/investors/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { host, preview } from "@/lib/agent/format";
import { riseVariants, spring, staggerContainer, transition } from "@/lib/motion";

/**
 * A single field with the source that backs it, when the proposal can carry one.
 * Today `EnrichmentField` has no per-field source, so `source` is always
 * undefined and the row falls back to the dialog's flat source-chip list — but
 * the row is ready to light up a `via {host}` chip the moment the payload does.
 */

export type EnrichmentReview = {
  proposalId: number;
  investorId: number;
  investorName: string;
  logoSrc?: string | null;
  fields: EnrichmentField[];
  sources: string[];
  skippedAi?: boolean;
};

/**
 * One reviewable diff row: a fixed label gutter, then old → new via the shared
 * `preview()`/`host()` renderer. Overwrite rows are visually demoted (amber tint
 * + chip on the label line), and the checkbox is wired to the chip via
 * `aria-describedby` so a screen reader hears the warning before the toggle.
 */
function DiffRow({
  field,
  checked,
  flash,
  onToggle,
}: {
  field: EnrichmentField;
  checked: boolean;
  flash: boolean;
  onToggle: () => void;
}) {
  const overwrites = field.old != null && field.old !== "";
  const chipId = useId();

  return (
    <motion.label
      variants={riseVariants}
      className={`group relative grid cursor-pointer grid-cols-[1rem_7rem_1fr] items-start gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/40 ${
        overwrites ? "bg-amber-500/5" : ""
      }`}
    >
      {/* Toggle flash — primary wash that fades out on accept. */}
      {flash && (
        <motion.span
          aria-hidden
          initial={{ opacity: 0.5 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: transition.fade.ease }}
          className="pointer-events-none absolute inset-0 rounded-md bg-primary/10"
        />
      )}

      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        aria-describedby={overwrites ? chipId : undefined}
        className="mt-0.5 size-3.5 cursor-pointer accent-[var(--primary)]"
      />

      <span className="flex min-w-0 flex-col gap-0.5 pt-px">
        <span className="truncate text-xs font-medium text-muted-foreground">{field.label}</span>
        {overwrites && (
          <span
            id={chipId}
            className="inline-flex w-fit items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300"
            title="Replaces a value already on the record — off by default."
          >
            <TriangleAlert className="size-2.5" /> overwrites
          </span>
        )}
      </span>

      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate" title={field.old == null ? undefined : String(field.old)}>
            {preview(field.old)}
          </span>
          <ArrowRight className="size-3 shrink-0" />
          <span className="truncate font-medium text-foreground" title={String(field.next)}>
            {preview(field.next)}
          </span>
        </span>
      </span>
    </motion.label>
  );
}

/**
 * Field-by-field approval of one enrichment proposal, recast as a crafted,
 * agent-signed review card: a hero header with the investor mark + a Bot-marked
 * "Claude researched N fields" line, a clean fixed-gutter diff (old → new),
 * overwrite fields demoted and starting unchecked, one-line bulk controls, a
 * full keyboard loop (Cmd+Enter approve, Esc reject, A=accept-all-safe), a
 * staggered reveal, and a brief check-morph success cue on approve.
 */
export function EnrichmentReviewDialog({
  review,
  index,
  total,
  busy,
  onApprove,
  onReject,
}: {
  review: EnrichmentReview;
  index: number;
  total: number;
  busy: boolean;
  onApprove: (acceptedFields: string[]) => void;
  onReject: () => void;
}) {
  const fields = review.fields;
  const safeKeys = fields.filter((f) => f.old == null || f.old === "").map((f) => f.key);

  const [accepted, setAccepted] = useState<Set<string>>(() => new Set(safeKeys));
  // One-shot per-row flash key — bumped on accept so the row washes primary.
  const [flashKey, setFlashKey] = useState<string | null>(null);
  // Local success cue: morph the button to a Check before the parent advances.
  const [approving, setApproving] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const approveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The dialog advances to the next review (or unmounts) within the flash/approve
  // windows, so clear both timers on unmount — no setState on an unmounted card.
  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (approveTimer.current) clearTimeout(approveTimer.current);
    },
    [],
  );

  function toggle(key: string) {
    setAccepted((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        setFlashKey(key);
        if (flashTimer.current) clearTimeout(flashTimer.current);
        flashTimer.current = setTimeout(() => setFlashKey(null), 240);
      }
      return next;
    });
  }

  const acceptAllSafe = () => setAccepted(new Set(safeKeys));
  const clearAll = () => setAccepted(new Set());

  function approve() {
    if (accepted.size === 0 || busy || approving) return;
    setApproving(true);
    // Let the check-morph land before the parent swaps in the next review.
    approveTimer.current = setTimeout(() => onApprove([...accepted]), 200);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (busy || approving) return;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      approve();
      return;
    }
    // Bare 'a' accepts all safe — but never while typing in a field.
    const el = document.activeElement as HTMLElement | null;
    const typing =
      el?.tagName === "INPUT" ||
      el?.tagName === "TEXTAREA" ||
      el?.tagName === "SELECT" ||
      el?.isContentEditable;
    if (e.key.toLowerCase() === "a" && !e.metaKey && !e.ctrlKey && !typing) {
      e.preventDefault();
      acceptAllSafe();
    }
  }

  const empty = fields.length === 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && !approving && onReject()}>
      <DialogContent className="sm:max-w-xl" onKeyDown={onKeyDown}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <InvestorAvatarClient
              name={review.investorName}
              logoSrc={review.logoSrc}
              className="h-8 w-8 rounded-md text-[11px]"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="truncate font-heading text-[15px] font-normal">
                {review.investorName}
                {total > 1 && (
                  <span className="ml-2 font-sans text-xs text-muted-foreground tabular-nums">
                    {index + 1} of {total}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription asChild>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Bot className="size-3.5 text-primary" />
                  {empty
                    ? "Claude finished its research"
                    : `Claude researched ${fields.length} field${fields.length === 1 ? "" : "s"}${
                        review.skippedAi ? " · web only" : ""
                      }`}
                </span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {empty ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/10">
              <Bot className="size-5 text-primary" />
            </span>
            <p className="max-w-[22rem] text-sm text-muted-foreground">
              Claude found nothing new to add — everything&rsquo;s already on the record.
            </p>
            <Button variant="outline" size="sm" onClick={onReject} autoFocus>
              Close
            </Button>
          </div>
        ) : (
          <>
            {/* Bulk control row — one-move accept of the safe majority. */}
            <div className="flex items-center justify-between gap-3 border-b pb-2">
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={acceptAllSafe}
                  className="underline-offset-2 hover:text-foreground hover:underline"
                >
                  Accept all safe
                </button>
                <button
                  type="button"
                  onClick={clearAll}
                  className="underline-offset-2 hover:text-foreground hover:underline"
                >
                  Clear
                </button>
              </div>
              <span className="font-sans text-xs text-muted-foreground tabular-nums">
                {accepted.size} of {fields.length} selected
              </span>
            </div>

            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto"
            >
              {fields.map((f) => (
                <DiffRow
                  key={f.key}
                  field={f}
                  checked={accepted.has(f.key)}
                  flash={flashKey === f.key}
                  onToggle={() => toggle(f.key)}
                />
              ))}
            </motion.div>

            {review.skippedAi && (
              <p className="text-[11px] text-muted-foreground">
                Set ANTHROPIC_API_KEY to also draft why-fit and talking points.
              </p>
            )}

            {review.sources.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Sources</span>
                {review.sources.slice(0, 6).map((s) => (
                  <a
                    key={s}
                    href={s}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {host(s)}
                  </a>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button variant="ghost" disabled={busy || approving} onClick={onReject}>
                Reject
              </Button>
              <Button
                disabled={busy || approving || accepted.size === 0}
                onClick={approve}
                title="Approve (⌘↵)"
              >
                {approving ? (
                  <motion.span
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={spring.gentle}
                    className="flex items-center gap-1.5"
                  >
                    <Check className="size-4" /> Applied
                  </motion.span>
                ) : (
                  <>
                    Approve {accepted.size} field{accepted.size === 1 ? "" : "s"}
                  </>
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
