"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bot, Check, Undo2, User, X } from "lucide-react";

import { batchApprove, discardProposal } from "@/app/(app)/agent/actions";
import { ProposalCard } from "@/components/agent/proposal-card";
import { SectionCard } from "@/components/round/section-card";
import { Button } from "@/components/ui/button";
import type { AgentLogEntry } from "@/lib/agent/log";
import { payloadFounderNetDelta, payloadRunwayDelta } from "@/lib/agent/proposal-payloads";
import type { ProposalView } from "@/lib/agent/proposals";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** How long the founder has to undo before the apply actually commits. */
const UNDO_MS = 10_000;

/** A queued, soft-cleared resolve awaiting its deferred server commit. */
type PendingResolve = {
  ids: number[];
  summary: string;
  action: "approve" | "reject";
  timer: ReturnType<typeof setTimeout>;
};

/** Sum the deterministic deltas of a batch into one human impact summary. */
function batchImpact(views: ProposalView[]): string {
  let runwayDelta = 0;
  let netDelta = 0;
  let advanced = 0;
  for (const v of views) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(v.payload) as Record<string, unknown>;
    } catch {
      /* ignore */
    }
    const r = payloadRunwayDelta(v.kind, payload);
    if (r) runwayDelta += r.after - r.before;
    const n = payloadFounderNetDelta(v.kind, payload);
    if (n) netDelta += n.founderNetAfter - n.founderNetBefore;
    // Only an investor status move counts as "advanced" — a round.checkStatus is
    // a round-level change, not an investor moving through the pipeline.
    if (v.kind === "investors.update") advanced += 1;
  }
  const parts: string[] = [];
  if (netDelta !== 0) parts.push(`${netDelta >= 0 ? "+" : "−"}$${Math.abs(Math.round(netDelta)).toLocaleString()} founder net`);
  if (runwayDelta !== 0) parts.push(`${runwayDelta >= 0 ? "+" : ""}${runwayDelta.toFixed(0)} mo runway`);
  if (advanced > 0) parts.push(`${advanced} investor${advanced === 1 ? "" : "s"} advanced`);
  return parts.join(", ");
}

function logWhen(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * The interactive review queue: a roving-tabindex list of ProposalCard with
 * select-checkbox + a sticky batch bar, keyboard control (j/k move, e approve,
 * x reject, a select-all, enter open diff), and optimistic resolve as a deferred
 * commit — a resolved card soft-clears immediately and an undo toast holds the
 * server action for {@link UNDO_MS}; navigating away flushes any pending commit.
 * Below the queue, a collapsed Activity SectionCard surfaces the agent log.
 */
export function ApprovalsQueue({
  proposals,
  log,
}: {
  proposals: ProposalView[];
  log: AgentLogEntry[];
}) {
  // Soft-cleared ids hide instantly but the server action is deferred (undo).
  const [clearedIds, setClearedIds] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [focusIdx, setFocusIdx] = useState(0);
  const [pending, setPending] = useState<PendingResolve | null>(null);
  const [liveMessage, setLiveMessage] = useState("");
  const [logFilter, setLogFilter] = useState<"all" | "claude" | "you">("all");
  // A batch that includes an irreversible (model-mutating) proposal needs an
  // explicit "apply anyway" — the per-card confirm doesn't cover the batch bar.
  const [batchConfirming, setBatchConfirming] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  // The authoritative pending resolve, kept in sync SYNCHRONOUSLY (not via an
  // effect) so the unmount-flush and the undo timer can't both commit it.
  const pendingRef = useRef<PendingResolve | null>(null);

  const visible = useMemo(
    () => proposals.filter((p) => !clearedIds.has(p.id)),
    [proposals, clearedIds],
  );

  // Clamp focus into range during render (a resolve can shrink the list).
  const safeFocusIdx = Math.max(0, Math.min(focusIdx, visible.length - 1));

  // Flush any pending deferred commit on unmount so a navigation away doesn't
  // silently drop the apply (commit-on-unmount, per the spec's undo contract).
  useEffect(() => {
    return () => {
      const p = pendingRef.current;
      if (!p) return;
      clearTimeout(p.timer);
      if (p.action === "approve") void batchApprove(p.ids);
      else void Promise.all(p.ids.map((id) => discardProposal(id)));
    };
  }, []);

  const commit = useCallback((resolve: PendingResolve) => {
    // Only the still-pending resolve commits, and it clears the ref first so a
    // racing path (timer vs unmount flush) no-ops. discardProposal isn't
    // idempotent — a double commit would write a duplicate rejection receipt.
    if (pendingRef.current !== resolve) return;
    pendingRef.current = null;
    clearTimeout(resolve.timer);
    if (resolve.action === "approve") void batchApprove(resolve.ids);
    else void Promise.all(resolve.ids.map((id) => discardProposal(id)));
    setPending((cur) => (cur === resolve ? null : cur));
  }, []);

  // Resolve = soft-clear now, schedule the real action after the undo window.
  const resolve = useCallback(
    (ids: number[], action: "approve" | "reject", summary: string) => {
      if (ids.length === 0) return;
      // Any earlier pending resolve commits immediately (only one undo at a time).
      const prev = pendingRef.current;
      if (prev) {
        clearTimeout(prev.timer);
        commit(prev);
      }
      setClearedIds((cur) => {
        const next = new Set(cur);
        ids.forEach((id) => next.add(id));
        return next;
      });
      setSelected((cur) => {
        const next = new Set(cur);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      const verb = action === "approve" ? "Approved" : "Rejected";
      setLiveMessage(`${verb} ${summary}`);
      const entry = { ids, action, summary } as PendingResolve;
      entry.timer = setTimeout(() => commit(entry), UNDO_MS);
      pendingRef.current = entry;
      setPending(entry);
    },
    [commit],
  );

  const undo = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setClearedIds((cur) => {
      const next = new Set(cur);
      p.ids.forEach((id) => next.delete(id));
      return next;
    });
    setPending(null);
    setLiveMessage("Undone");
  }, []);

  const approveOne = useCallback(
    (view: ProposalView) => resolve([view.id], "approve", view.summary),
    [resolve],
  );
  const rejectOne = useCallback(
    (view: ProposalView) => resolve([view.id], "reject", view.summary),
    [resolve],
  );

  const selectedViews = useMemo(
    () => visible.filter((v) => selected.has(v.id)),
    [visible, selected],
  );
  const batchHasIrreversible = useMemo(
    () => selectedViews.some((v) => !v.reversible),
    [selectedViews],
  );
  const batchImpactText = useMemo(() => batchImpact(selectedViews), [selectedViews]);

  function approveSelected() {
    if (selectedViews.length === 0) return;
    // Gate a batch that touches the model behind one explicit confirm.
    if (batchHasIrreversible && !batchConfirming) {
      setBatchConfirming(true);
      return;
    }
    setBatchConfirming(false);
    const ids = selectedViews.map((v) => v.id);
    const summary =
      selectedViews.length === 1 ? selectedViews[0].summary : `${selectedViews.length} proposals`;
    resolve(ids, "approve", summary);
  }

  function clearSelection() {
    setSelected(new Set());
    setBatchConfirming(false);
  }

  function toggleSelect(id: number, next: boolean) {
    setBatchConfirming(false);
    setSelected((cur) => {
      const set = new Set(cur);
      if (next) set.add(id);
      else set.delete(id);
      return set;
    });
  }

  function selectAll() {
    setBatchConfirming(false);
    setSelected((cur) =>
      cur.size === visible.length ? new Set() : new Set(visible.map((v) => v.id)),
    );
  }

  // Keyboard: j/k move focus, e approve, x reject, a select-all, enter focus card.
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const clamp = (n: number) => Math.max(0, Math.min(visible.length - 1, n));
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => clamp(i + 1));
    } else if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => clamp(i - 1));
    } else if (e.key === "e") {
      const v = visible[safeFocusIdx];
      if (!v) return;
      // Irreversible kinds can't be fast-applied — the founder must use the
      // Approve button's confirm; surface why instead of a silent no-op.
      if (v.reversible) approveOne(v);
      else setLiveMessage("This change can’t be undone — use Approve to confirm.");
    } else if (e.key === "x") {
      const v = visible[safeFocusIdx];
      if (v) rejectOne(v);
    } else if (e.key === "a") {
      e.preventDefault();
      selectAll();
    }
  }

  // Move DOM focus to the focused card (roving tabindex) after a resolve — but
  // never yank focus away from something the founder is using outside the queue
  // (the activity filters, a dialog); only manage focus when it's already in the
  // list or nowhere in particular.
  useEffect(() => {
    const active = document.activeElement;
    if (active && active !== document.body && !listRef.current?.contains(active)) return;
    const nodes = listRef.current?.querySelectorAll<HTMLElement>('[role="listitem"]');
    nodes?.[safeFocusIdx]?.focus({ preventScroll: false });
  }, [safeFocusIdx, visible.length]);

  const filteredLog = useMemo(() => {
    if (logFilter === "all") return log;
    if (logFilter === "claude") return log.filter((e) => e.kind === "files.patch" || e.status === "proposed");
    // "You" = the resolutions the founder made (applied / rejected).
    return log.filter((e) => e.status === "applied" || e.status === "rejected");
  }, [log, logFilter]);

  if (proposals.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card/40 p-10 text-center">
          <p className="text-sm text-foreground">Nothing waiting on you.</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            When your agent proposes a change — a new investor, a synced meeting, a
            follow-up task — it lands here for a quick yes or no.
          </p>
        </div>
        <ActivitySection
          log={filteredLog}
          filter={logFilter}
          onFilter={setLogFilter}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={listRef}
        role="list"
        aria-label="Pending agent proposals"
        onKeyDown={onKeyDown}
        className="flex flex-col gap-3"
      >
        <AnimatePresence initial={false}>
          {visible.map((view, idx) => (
            <ProposalCard
              key={view.id}
              view={view}
              selected={selected.has(view.id)}
              focused={idx === safeFocusIdx}
              busy={false}
              onSelect={(next) => toggleSelect(view.id, next)}
              onApprove={() => approveOne(view)}
              onReject={() => rejectOne(view)}
              onFocus={() => setFocusIdx(idx)}
            />
          ))}
        </AnimatePresence>
      </div>

      {/* aria-live region for resolve outcomes (drives screen-reader feedback). */}
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>

      <AnimatePresence>
        {selectedViews.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, y: 12, height: 0 }}
            transition={spring.gentle}
            className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/95 p-3 shadow-sm backdrop-blur"
          >
            <span className="text-sm text-foreground">
              {batchConfirming ? (
                <span className="text-destructive">
                  Some of these can’t be undone — apply anyway?
                </span>
              ) : (
                <>
                  Approve <span className="tabular-nums">{selectedViews.length}</span>
                  {batchImpactText ? (
                    <span className="text-muted-foreground"> · <span className="tabular-nums">{batchImpactText}</span></span>
                  ) : null}
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={clearSelection}>
                {batchConfirming ? "Cancel" : "Clear"}
              </Button>
              <Button size="sm" onClick={approveSelected}>
                <Check className="size-3" />{" "}
                {batchConfirming ? (
                  "Apply anyway"
                ) : (
                  <>Approve <span className="tabular-nums">{selectedViews.length}</span></>
                )}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pending && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.15 }}
            role="status"
            className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-card px-4 py-2 shadow-md"
          >
            <span className="text-sm text-foreground">
              {pending.action === "approve" ? "Approved" : "Rejected"}{" "}
              <span className="text-muted-foreground">{pending.summary}</span>
            </span>
            <button
              type="button"
              onClick={undo}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-medium text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Undo2 className="size-3.5" /> Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <ActivitySection log={filteredLog} filter={logFilter} onFilter={setLogFilter} />
    </div>
  );
}

/** The append-only agent log as a collapsed Activity timeline (audit receipts). */
function ActivitySection({
  log,
  filter,
  onFilter,
}: {
  log: AgentLogEntry[];
  filter: "all" | "claude" | "you";
  onFilter: (f: "all" | "claude" | "you") => void;
}) {
  return (
    <SectionCard
      title="Recent activity"
      description="Every move your agent proposed, applied, or you rejected."
      defaultOpen={false}
    >
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {(["all", "claude", "you"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onFilter(f)}
            aria-pressed={filter === f}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
              filter === f
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted/60",
            )}
          >
            {f === "claude" && <Bot className="size-3" />}
            {f === "you" && <User className="size-3" />}
            {f === "all" ? "All" : f === "claude" ? "Claude Code" : "You"}
          </button>
        ))}
      </div>

      {log.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {log.map((e, i) => (
            <li key={`${e.ts}-${i}`} className="flex items-start gap-3 text-sm">
              <span
                className={cn(
                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                  e.status === "applied" && "bg-primary",
                  e.status === "rejected" && "bg-destructive",
                  e.status === "proposed" && "bg-muted-foreground",
                )}
                aria-hidden
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-foreground">{e.summary}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {e.status === "rejected" ? <X className="size-3" /> : <Check className="size-3" />}
                  {e.status} · {e.kind} · {logWhen(e.ts)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
