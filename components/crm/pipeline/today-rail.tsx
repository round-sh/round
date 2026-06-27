"use client";

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlarmClock, Bot, Check, ChevronDown, Clock, PenLine, Sparkles } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { agentAskForStatus } from "@/lib/crm/stages";
import { ease, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { GhostProposal, PipelineCard } from "./types";

/** How many rows a bucket shows before "Show all N" hands off to the filter. */
const BUCKET_CAP = 5;

type BucketKey = "overdue" | "stale" | "noNextStep" | "agent";

type Bucket = {
  key: BucketKey;
  label: string;
  icon: typeof AlarmClock;
  iconClass: string;
  /** Whether rows in this bucket offer the inline "set next step" affordance. */
  resolvable: boolean;
};

const BUCKETS: Bucket[] = [
  { key: "overdue", label: "Overdue", icon: AlarmClock, iconClass: "text-rose-500", resolvable: true },
  { key: "stale", label: "Gone quiet", icon: Clock, iconClass: "text-amber-500", resolvable: true },
  { key: "noNextStep", label: "No next step", icon: PenLine, iconClass: "text-muted-foreground", resolvable: true },
  { key: "agent", label: "Agent waiting", icon: Bot, iconClass: "text-primary", resolvable: false },
];

/** The one-line reason a card surfaced in a given bucket. */
function reasonFor(key: BucketKey, card: PipelineCard, agentCount: number): string {
  switch (key) {
    case "overdue":
      return "Next action overdue";
    case "stale":
      // The card only carries the boolean isStale flag (the day threshold is a
      // workspace setting), so keep the reason honest rather than asserting a
      // specific, possibly-wrong day count.
      return "No recent contact";
    case "noNextStep":
      return "Engaged with no next step";
    case "agent":
      return agentCount === 1 ? "1 agent proposal waiting" : `${agentCount} agent proposals waiting`;
  }
}

/**
 * The "Today" triage rail: a collapsible panel above the board that turns the
 * deterministic attention signals already computed server-side (overdue, gone
 * quiet, no next step, agent waiting) into a ranked, one-click-resolve to-do
 * list. Reads from the client's optimistic cards so a just-set next step or
 * just-moved card leaves the rail immediately. No new server mechanism — it
 * routes through the existing updateNextAction / createAgentAskProposal actions
 * the client shell already owns.
 */
export function TodayRail({
  cards,
  ghosts,
  open,
  onOpenChange,
  onOpen,
  onAskAgent,
  onSetNextStep,
  onShowAttention,
}: {
  cards: PipelineCard[];
  ghosts: GhostProposal[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: (card: PipelineCard) => void;
  onAskAgent: (card: PipelineCard) => void;
  onSetNextStep: (card: PipelineCard, text: string) => void;
  onShowAttention: () => void;
}) {
  // Investors with a pending status-move ghost also "wait on the agent".
  const ghostIds = useMemo(() => new Set(ghosts.map((g) => g.investorId)), [ghosts]);

  // Bucket the cards in priority order, each card landing in its first matching
  // band so a single investor never appears twice.
  const byBucket = useMemo(() => {
    const out: Record<BucketKey, PipelineCard[]> = {
      overdue: [],
      stale: [],
      noNextStep: [],
      agent: [],
    };
    for (const c of cards) {
      if (c.isOverdue) out.overdue.push(c);
      else if (c.isStale) out.stale.push(c);
      else if (c.noNextStep) out.noNextStep.push(c);
      else if (c.pendingProposalCount > 0 || ghostIds.has(c.id)) out.agent.push(c);
    }
    return out;
  }, [cards, ghostIds]);

  const total =
    byBucket.overdue.length +
    byBucket.stale.length +
    byBucket.noNextStep.length +
    byBucket.agent.length;

  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <div className="rounded-lg border bg-card/60">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left"
            aria-label="Today — what needs you next"
          >
            <Sparkles className="size-3.5 text-primary" />
            <span className="font-heading text-[15px] font-normal text-foreground">Today</span>
            <span
              className={cn(
                "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-medium tabular-nums",
                total > 0 ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
              )}
            >
              {total}
            </span>
            <span className="ml-1 truncate text-xs text-muted-foreground">
              {total > 0 ? "needs you next" : "all caught up"}
            </span>
            <ChevronDown
              className={cn(
                "ml-auto size-4 text-muted-foreground transition-transform duration-200",
                open && "rotate-180",
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="flex flex-col gap-3 border-t px-3 py-3">
            {total === 0 ? (
              <p className="py-2 text-center text-xs text-muted-foreground">
                All caught up — nothing needs you right now.
              </p>
            ) : (
              BUCKETS.map((bucket) => {
                const rows = byBucket[bucket.key];
                if (rows.length === 0) return null;
                const Icon = bucket.icon;
                const capped = rows.slice(0, BUCKET_CAP);
                return (
                  <section key={bucket.key} className="flex flex-col gap-1.5">
                    <header className="flex items-center gap-1.5">
                      <Icon className={cn("size-3.5", bucket.iconClass)} />
                      <span className="text-xs font-medium text-muted-foreground">{bucket.label}</span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/70">
                        {rows.length}
                      </span>
                    </header>

                    <AnimatePresence initial={false}>
                      {capped.map((card) => (
                        <TodayRow
                          key={card.id}
                          card={card}
                          bucket={bucket}
                          reason={reasonFor(
                            bucket.key,
                            card,
                            card.pendingProposalCount || (ghostIds.has(card.id) ? 1 : 0),
                          )}
                          onOpen={onOpen}
                          onAskAgent={onAskAgent}
                          onSetNextStep={onSetNextStep}
                        />
                      ))}
                    </AnimatePresence>

                    {rows.length > capped.length && (
                      <button
                        type="button"
                        onClick={onShowAttention}
                        className="self-start text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        Show all {rows.length}
                      </button>
                    )}
                  </section>
                );
              })
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

/**
 * One triage row. Resolvable buckets offer an inline "set next step" input
 * (commits via onSetNextStep) and a stage-aware "Draft" delegation; the agent
 * bucket jumps to the card. On resolve, the row plays a brief check then fades
 * out as the optimistic card drops out of its bucket.
 */
function TodayRow({
  card,
  bucket,
  reason,
  onOpen,
  onAskAgent,
  onSetNextStep,
}: {
  card: PipelineCard;
  bucket: Bucket;
  reason: string;
  onOpen: (card: PipelineCard) => void;
  onAskAgent: (card: PipelineCard) => void;
  onSetNextStep: (card: PipelineCard, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [resolved, setResolved] = useState(false);
  // Escape unmounts the input → onBlur→commit with the still-typed draft; this
  // ref makes commit no-op that trailing blur so cancel truly cancels.
  const cancelRef = useRef(false);
  const agentAsk = agentAskForStatus(card.status);

  function cancelEdit() {
    cancelRef.current = true;
    setEditing(false);
    setDraft("");
  }
  function commit() {
    setEditing(false);
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }
    const text = draft.trim();
    setDraft("");
    if (!text) return;
    setResolved(true);
    onSetNextStep(card, text);
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={spring.gentle}
      className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5"
    >
      <InvestorAvatarClient name={card.name} logoSrc={card.logoSrc} />

      <button
        type="button"
        onClick={() => onOpen(card)}
        className="min-w-0 shrink-0 truncate text-left text-sm text-foreground hover:underline"
      >
        {card.name}
      </button>

      {editing && bucket.resolvable ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.15, ease: ease.out }}
          className="min-w-0 flex-1"
        >
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") cancelEdit();
            }}
            onBlur={commit}
            placeholder="What’s the next move? ⏎"
            className="h-7 text-xs"
          />
        </motion.div>
      ) : (
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{reason}</span>
      )}

      {!editing && (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {resolved ? (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
              <Check className="size-3.5" /> Done
            </span>
          ) : bucket.resolvable ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                onClick={() => setEditing(true)}
              >
                Set next step
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 gap-1 px-2 text-xs text-primary"
                onClick={() => {
                  setResolved(true);
                  onAskAgent(card);
                }}
              >
                <PenLine className="size-3" /> {agentAsk.label.replace(/ \(agent\)$/, "")}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => onOpen(card)}
            >
              Review
            </Button>
          )}
        </div>
      )}
    </motion.div>
  );
}
