"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bot, Check, ChevronDown, ChevronUp, Globe, Sparkles } from "lucide-react";

import {
  approveProposalFromBoard,
  getInvestorDetail,
  rejectProposalFromBoard,
} from "@/app/(app)/crm/pipeline/actions";
import type { PipelineCard } from "@/components/crm/pipeline/types";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FALLBACK_STATUS_STYLE,
  FALLBACK_TIER_STYLE,
  STATUS_STYLES,
  TIER_STYLES,
} from "@/lib/crm/stages";
import { riseVariants, spring, transition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { ActivityTab } from "./activity-tab";
import { ProfileTab } from "./profile-tab";
import { SignalsTab } from "./signals-tab";
import { TalkingPointsTab } from "./talking-points-tab";

export type InvestorDetail = NonNullable<Awaited<ReturnType<typeof getInvestorDetail>>>;

/**
 * Extras only the pipeline surface can offer: the optimistic card (instant
 * header, no fetch flash), stage changes routed through the board's single
 * mutation path, and prev/next triage over the current filtered view.
 */
export type BoardContext = {
  card: PipelineCard;
  allStatuses: string[];
  onMove: (card: PipelineCard, status: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
  /** Triage position over the current filtered board view (0-based). */
  index?: number;
  /** Total cards in the current filtered board view. */
  total?: number;
};

/**
 * Content-aware skeleton that mirrors the real header + tabs layout, so the
 * real content swaps in with no jump (avatar, name, tier pill, lede, tab bar,
 * two section blocks). Shared by both loading branches.
 */
function SheetSkeleton() {
  return (
    <>
      {/* Radix requires an accessible title on the dialog/sheet content even
          while the investor is still loading; expose one (and a description)
          for screen readers without affecting the visual skeleton. */}
      <SheetTitle className="sr-only">Loading investor</SheetTitle>
      <SheetDescription className="sr-only">
        Investor details are loading.
      </SheetDescription>
      <SheetHeader className="gap-2 pb-2">
        <div className="flex items-center gap-2.5 pr-10">
          <Skeleton className="size-9 shrink-0 rounded-md" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-5 w-8 rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-44 rounded-md" />
          <Skeleton className="h-4 w-16" />
        </div>
      </SheetHeader>
      <div className="flex items-center gap-2 border-b px-4 pb-2.5">
        {[
          { id: "tab-1", w: "w-14" },
          { id: "tab-2", w: "w-12" },
          { id: "tab-3", w: "w-20" },
          { id: "tab-4", w: "w-14" },
        ].map(({ id, w }) => (
          <Skeleton key={id} className={cn("h-5 rounded", w)} />
        ))}
      </div>
      <div className="flex flex-col gap-3 px-4 pt-4">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-20 w-full rounded-lg" />
        <Skeleton className="h-20 w-full rounded-lg" />
      </div>
    </>
  );
}

/** Small icon link-out (website / LinkedIn / X) in the sheet header. */
function LinkOut({
  href,
  title,
  children,
}: {
  href: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      {children}
    </a>
  );
}

/**
 * Unified investor detail sheet — the founder's briefing for one investor,
 * opened from the investors table or the pipeline board. Profile (who they
 * are + capture), Signals (live feed), Talking points (generate + save),
 * Activity (merged timeline). Board-only affordances (stage select, prev/next)
 * appear when a `board` context is passed.
 */
export function InvestorSheet({
  investorId,
  onOpenChange,
  board,
  onEnrich,
  onPrev,
  onNext,
  index,
  total,
  refreshToken = 0,
}: {
  investorId: number | null;
  onOpenChange: (open: boolean) => void;
  board?: BoardContext | null;
  /** Run the enrichment flow for this investor — passed by surfaces that own
      the stepper/review machinery (the investors page). Absent → no button. */
  onEnrich?: () => void;
  /** Table-surface triage: prev/next over the current filtered view. The board
      passes its own via `board`; the table passes these directly. */
  onPrev?: () => void;
  onNext?: () => void;
  /** Triage position (0-based) and size of the current filtered view — drives
      the "3 of 24" counter. The board can also supply these via `board`. */
  index?: number;
  total?: number;
  /** Bump to refetch the open detail (e.g. after an enrichment is approved). */
  refreshToken?: number;
}) {
  const [detail, setDetail] = useState<InvestorDetail | null>(null);
  const [proposalPending, startProposalTransition] = useTransition();
  // Transient success cue: pulse the tier/status pill in the user accent when a
  // stage advances or a proposal is approved. Cleared after one beat.
  const [celebrate, setCelebrate] = useState(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function pulseSuccess() {
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setCelebrate(true);
    celebrateTimer.current = setTimeout(() => setCelebrate(false), 600);
  }

  useEffect(() => {
    return () => {
      if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    };
  }, []);

  // State is fresh per investor (both surfaces key this component by id); the
  // effect only streams the fetched detail in.
  useEffect(() => {
    if (investorId == null) return;
    let cancelled = false;
    getInvestorDetail(investorId).then((d) => {
      if (!cancelled) setDetail(d);
    });
    return () => {
      cancelled = true;
    };
  }, [investorId, refreshToken]);

  const refresh = () => {
    if (investorId != null) getInvestorDetail(investorId).then(setDetail);
  };

  const inv = detail?.investor;
  const card = board?.card ?? null;

  // Prev/next can come from the board context or be passed directly by the
  // table surface — render the existing chevrons whenever either side offers them.
  const prev = board?.onPrev ?? onPrev;
  const next = board?.onNext ?? onNext;
  const hasNav = prev != null || next != null;

  // Triage position — "3 of 24". Either surface can supply index/total.
  const triageIndex = board?.index ?? index;
  const triageTotal = board?.total ?? total;
  const hasCounter =
    triageIndex != null && triageTotal != null && triageTotal > 0;

  // Stage advance through the board's single mutation path, with a success cue.
  function moveStage(c: PipelineCard, status: string) {
    board?.onMove(c, status);
    pulseSuccess();
  }

  // Keyboard triage loop on the sheet shell — j/↓ next, k/↑ prev. Ignores
  // events from inputs so inline-edit arrow keys keep working; Esc stays Radix.
  function onSheetKeyDown(e: React.KeyboardEvent) {
    const el = e.target as HTMLElement | null;
    if (
      el &&
      (el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.isContentEditable)
    ) {
      return;
    }
    if ((e.key === "ArrowUp" || e.key === "k") && prev) {
      e.preventDefault();
      prev();
    } else if ((e.key === "ArrowDown" || e.key === "j") && next) {
      e.preventDefault();
      next();
    }
  }

  // Approve / dismiss the most-urgent pending proposal at sheet level.
  const topProposal = detail?.pendingProposals[0] ?? null;
  const proposalCount = detail?.pendingProposals.length ?? 0;

  // Activity volume on the tab trigger — mirrors the Signals count so the
  // founder gauges where to look without opening each tab. Canceled tasks are
  // archived (hidden on the board), so they don't count toward the badge.
  const activityCount = detail
    ? detail.meetings.length +
      detail.tasks.filter((t) => t.status !== "canceled").length +
      detail.drafts.length +
      detail.objections.length
    : 0;
  const proposalSummary =
    proposalCount > 1
      ? `Claude found ${proposalCount} updates — review`
      : `Claude found 1 update — review`;

  // The board already holds the card — render the header instantly from it
  // while the full detail streams in. The table surface skeletons briefly.
  const name = inv?.name ?? card?.name;
  const tier = inv?.tier ?? card?.tier ?? null;
  const logoSrc = detail?.logoSrc ?? card?.logoSrc ?? null;
  const status = card?.status ?? inv?.status;
  const type = inv?.type ?? card?.type;
  const checkSize = inv?.checkSize ?? card?.checkSize;
  const fit = inv?.fit ?? card?.fit;

  return (
    <Sheet open={investorId !== null} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        revealStagger
        onKeyDown={onSheetKeyDown}
        className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-lg"
      >
        {name != null ? (
          <>
            <motion.div variants={riseVariants}>
            <SheetHeader className="gap-2 pb-2">
              <SheetTitle className="flex items-center gap-2.5 pr-10">
                <InvestorAvatarClient
                  name={name}
                  logoSrc={logoSrc}
                  className="h-9 w-9 rounded-md object-contain text-sm"
                />
                <span className="min-w-0 truncate">{name}</span>
                <motion.span
                  // Success cue: a single accent pulse + ring fade on stage
                  // advance / proposal approve. Multi-keyframe, so it uses the
                  // pulse tween (springs only take two keyframes); motion-safe via
                  // the global MotionConfig (auto-collapses under reduced motion).
                  animate={
                    celebrate
                      ? {
                          scale: [1, 1.06, 1],
                          boxShadow: [
                            "0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)",
                            "0 0 0 3px color-mix(in srgb, var(--primary) 40%, transparent)",
                            "0 0 0 0 color-mix(in srgb, var(--primary) 0%, transparent)",
                          ],
                        }
                      : { scale: 1 }
                  }
                  transition={transition.pulse}
                  className={cn(
                    "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded px-1.5 text-xs font-medium",
                    TIER_STYLES[tier ?? "—"] ?? FALLBACK_TIER_STYLE,
                  )}
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    {celebrate ? (
                      <motion.span
                        key="check"
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0, opacity: 0 }}
                        transition={spring.gentle}
                        className="flex items-center"
                      >
                        <Check className="size-3" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="tier"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                      >
                        {tier ?? "—"}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.span>
                <span className="ml-auto flex shrink-0 items-center gap-0.5">
                  {onEnrich && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
                      title="Enrich — research this investor and review what lands"
                      onClick={onEnrich}
                    >
                      <Sparkles className="size-3.5" /> Enrich
                    </Button>
                  )}
                  {inv && (inv.website ?? inv.link) && (
                    <LinkOut
                      href={(inv.website ?? inv.link) as string}
                      title={`Website — ${inv.website ?? inv.link}`}
                    >
                      <Globe className="size-3.5" />
                    </LinkOut>
                  )}
                  {inv?.linkedin && (
                    <LinkOut href={inv.linkedin} title={`LinkedIn — ${inv.linkedin}`}>
                      <span className="text-[11px] font-semibold">in</span>
                    </LinkOut>
                  )}
                  {inv?.xHandle && (
                    <LinkOut href={`https://x.com/${inv.xHandle}`} title={`X — @${inv.xHandle}`}>
                      <span className="text-[11px] font-semibold">𝕏</span>
                    </LinkOut>
                  )}
                  {hasNav && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        disabled={!prev}
                        onClick={prev}
                        aria-label="Previous investor"
                      >
                        <ChevronUp className="size-4" />
                      </Button>
                      {hasCounter && (
                        <span className="px-0.5 text-xs tabular-nums text-muted-foreground">
                          {triageIndex! + 1} of {triageTotal}
                        </span>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        disabled={!next}
                        onClick={next}
                        aria-label="Next investor"
                      >
                        <ChevronDown className="size-4" />
                      </Button>
                    </>
                  )}
                </span>
              </SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2">
                {board ? (
                  // Stage is changeable right here — same path as a drag.
                  <Select value={board.card.status} onValueChange={(s) => moveStage(board.card, s)}>
                    <SelectTrigger size="sm" className="h-7 w-44 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {board.allStatuses.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  status && (
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-xs",
                        STATUS_STYLES[status] ?? FALLBACK_STATUS_STYLE,
                      )}
                    >
                      {status}
                    </span>
                  )
                )}
                {type && <span>{type}</span>}
                {checkSize && <span className="tabular-nums">{checkSize}</span>}
                {fit != null && <span>fit {fit}/10</span>}
              </SheetDescription>
            </SheetHeader>
            </motion.div>

            {/* Agent's "waiting on you" — surfaced at sheet level on open, the
                first thing a founder sees after a call. One canonical primitive. */}
            {topProposal && (
              <motion.div variants={riseVariants} className="px-4 pb-1">
                <AgentProposalBanner
                  summary={proposalSummary}
                  pending={proposalPending}
                  onApprove={() =>
                    startProposalTransition(async () => {
                      await approveProposalFromBoard(topProposal.id);
                      pulseSuccess();
                      refresh();
                    })
                  }
                  onReject={() =>
                    startProposalTransition(async () => {
                      await rejectProposalFromBoard(topProposal.id);
                      refresh();
                    })
                  }
                />
              </motion.div>
            )}

            <motion.div variants={riseVariants} className="flex min-h-0 flex-1 flex-col">
            <Tabs defaultValue="profile" className="flex min-h-0 flex-1 flex-col gap-0">
              <TabsList variant="line" className="w-full justify-start border-b px-4 pb-1.5">
                <TabsTrigger value="profile" className="flex-none gap-1 px-2">
                  Profile
                  {/* Agent-waiting cue: a Bot dot when Claude has pending moves
                      on this investor, so the founder sees it before opening. */}
                  {proposalCount > 0 && (
                    <span
                      className="inline-flex items-center"
                      title={`${proposalCount} pending — Claude is waiting`}
                    >
                      <Bot className="size-3 text-primary" />
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="signals" className="flex-none px-2">
                  Signals
                  {detail && detail.signals.length + detail.feed.length > 0 && (
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {detail.signals.length + detail.feed.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="talking-points" className="flex-none px-2">
                  Talking points
                </TabsTrigger>
                <TabsTrigger value="activity" className="flex-none px-2">
                  Activity
                  {activityCount > 0 && (
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {activityCount}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
              <div className="px-4 pb-6 pt-4">
                {detail ? (
                  <>
                    <TabsContent value="profile">
                      <ProfileTab detail={detail} refresh={refresh} />
                    </TabsContent>
                    <TabsContent value="signals">
                      <SignalsTab detail={detail} refresh={refresh} />
                    </TabsContent>
                    <TabsContent value="talking-points">
                      <TalkingPointsTab detail={detail} refresh={refresh} />
                    </TabsContent>
                    <TabsContent value="activity">
                      <ActivityTab detail={detail} />
                    </TabsContent>
                  </>
                ) : (
                  <div className="flex flex-col gap-3">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-20 w-full rounded-lg" />
                    <Skeleton className="h-20 w-full rounded-lg" />
                  </div>
                )}
              </div>
            </Tabs>
            </motion.div>
          </>
        ) : (
          <motion.div variants={riseVariants}>
            <SheetSkeleton />
          </motion.div>
        )}
      </SheetContent>
    </Sheet>
  );
}
