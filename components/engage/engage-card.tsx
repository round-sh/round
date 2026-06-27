"use client";

import * as React from "react";
import { Check, ExternalLink, Heart, Loader2, MessageCircle, PenLine, Repeat2, Sparkles, X } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { AGE_DOT_CLASS, ageDotTitle } from "@/lib/crm/signals";
import { cn } from "@/lib/utils";

import {
  draftReply,
  dismissPost,
  generatePostIdea,
  likePost,
  logEngagement,
  markEngaged,
  markPostSeen,
} from "@/app/(app)/engage/actions";
import type { EngageCardDTO, ReplyAngle } from "./types";
import { WarmthBadge } from "./warmth-badge";
import { WhyChips } from "./why-chips";

/** Compact metric formatting: 1234 → "1.2k". */
function compact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

/** Coarse relative time: "2m" / "3h" / "5d". */
function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const secs = (Date.now() - Date.parse(iso)) / 1000;
  if (Number.isNaN(secs)) return "";
  if (secs < 3600) return `${Math.max(1, Math.round(secs / 60))}m`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h`;
  return `${Math.round(secs / 86400)}d`;
}

function replyIntent(postId: string, text: string): string {
  const base = `https://x.com/intent/post?in_reply_to=${postId}`;
  return text ? `${base}&text=${encodeURIComponent(text)}` : base;
}

const ANGLE_HINT: Record<string, string> = {
  "Add insight": "Adds a specific, useful point",
  "Sharp question": "Asks something that invites a reply",
  Contrarian: "A respectful, well-argued counter",
};

/**
 * One feed card: the post + the move. Draft reply opens an inline, editable,
 * founder-voice draft (or falls back to opening X when AI is unavailable);
 * approving posts the touch and opens the X composer. Dismiss/engage remove the
 * card from the briefing (the parent owns the optimistic exit).
 */
export function EngageCard({
  card,
  aiEnabled,
  focused,
  onResolve,
  onOpenInvestor,
}: {
  card: EngageCardDTO;
  aiEnabled: boolean;
  focused: boolean;
  onResolve: (postId: string) => void;
  onOpenInvestor: (investorId: number) => void;
}) {
  const [pending, startTransition] = React.useTransition();
  const [expanded, setExpanded] = React.useState(false);
  const [angles, setAngles] = React.useState<ReplyAngle[] | null>(null);
  const [chosen, setChosen] = React.useState(0);
  const [body, setBody] = React.useState("");
  const [drafting, setDrafting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [ideaSaved, setIdeaSaved] = React.useState(false);

  const openComposer = (text: string) => {
    window.open(replyIntent(card.postId, text), "_blank", "noopener");
  };

  // Draft reply: ask for angles (AI) or fall straight to the X composer.
  const handleDraft = () => {
    setError(null);
    if (!aiEnabled) {
      openComposer("");
      startTransition(async () => {
        await markPostSeen(card.postId);
        onResolve(card.postId);
      });
      return;
    }
    setDrafting(true);
    startTransition(async () => {
      const res = await draftReply(card.postId);
      setDrafting(false);
      if (!res.ok) return setError(res.error ?? "Draft failed.");
      if (!res.angles || res.angles.length === 0) {
        // AI unavailable server-side — open X with the post in view instead.
        openComposer("");
        await markPostSeen(card.postId);
        onResolve(card.postId);
        return;
      }
      setAngles(res.angles);
      setChosen(0);
      setBody(res.angles[0].body);
    });
  };

  // Regenerate with optional founder steering ("sharper", "add a number", …) —
  // the instruction param is already plumbed through draftReply/generateXReply.
  const regenerate = (instruction?: string) => {
    setError(null);
    setDrafting(true);
    startTransition(async () => {
      const res = await draftReply(card.postId, instruction);
      setDrafting(false);
      if (!res.ok) return setError(res.error ?? "Draft failed.");
      if (res.angles && res.angles.length > 0) {
        setAngles(res.angles);
        setChosen(0);
        setBody(res.angles[0].body);
      }
    });
  };

  const post = () => {
    startTransition(async () => {
      const res = await logEngagement(card.postId, body);
      if (!res.ok) return setError(res.error ?? "Couldn't post.");
      if (res.url) window.open(res.url, "_blank", "noopener");
      onResolve(card.postId);
    });
  };

  const dismiss = () => {
    onResolve(card.postId); // optimistic
    startTransition(() => {
      void dismissPost(card.postId);
    });
  };

  const openOnX = () => {
    if (card.url) window.open(card.url, "_blank", "noopener");
    startTransition(() => {
      void markPostSeen(card.postId);
    });
  };

  // Quick like — open X's like intent and record the touch (read-only token).
  const like = () => {
    startTransition(async () => {
      const res = await likePost(card.postId);
      if (!res.ok) return setError(res.error ?? "Couldn't like.");
      if (res.url) window.open(res.url, "_blank", "noopener");
      onResolve(card.postId);
    });
  };

  // "I replied on X already" — record the touch without the in-app draft flow,
  // then drop the card from the briefing (the record lives on the investor
  // timeline + the post's "Replied" badge in their feed).
  const markReplied = () => {
    startTransition(async () => {
      const res = await markEngaged(card.postId);
      if (!res.ok) return setError(res.error ?? "Couldn't mark replied.");
      onResolve(card.postId);
    });
  };

  const writeAbout = () => {
    setError(null);
    startTransition(async () => {
      const res = await generatePostIdea(card.postId);
      if (!res.ok) return setError(res.error ?? "Couldn't draft a post.");
      setIdeaSaved(true);
    });
  };

  const authorLabel = card.authorName ?? (card.authorHandle ? `@${card.authorHandle}` : "Unknown");

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 transition-colors",
        focused && "ring-2 ring-primary/40",
      )}
    >
      {/* Header: author + CRM badge + freshness + post age */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => (card.investorId != null ? onOpenInvestor(card.investorId) : openOnX())}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <InvestorAvatarClient name={authorLabel} logoSrc={card.logoSrc} />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-medium text-foreground">{authorLabel}</span>
              {card.isInvestor && card.tier ? (
                <span className="shrink-0 rounded bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
                  {card.tier}-tier
                </span>
              ) : null}
              <WarmthBadge stage={card.warmthStage} className="shrink-0" />
              {card.isInvestor && card.ageDot ? (
                <span
                  className={cn("size-1.5 shrink-0 rounded-full", AGE_DOT_CLASS[card.ageDot])}
                  title={ageDotTitle(card.daysQuiet)}
                  aria-hidden
                />
              ) : null}
            </span>
            {card.authorHandle ? (
              <span className="truncate text-xs text-muted-foreground">@{card.authorHandle}</span>
            ) : null}
          </span>
        </button>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground/70">
          {relativeTime(card.createdAtISO)}
        </span>
      </div>

      {/* Post body — expandable in place so the founder reads the whole thing */}
      <div className="flex flex-col items-start gap-1">
        <p
          className={cn(
            "whitespace-pre-wrap text-sm leading-relaxed text-foreground/90",
            !expanded && "line-clamp-4",
          )}
        >
          {card.text}
        </p>
        {card.text.length > 220 ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {expanded ? "Show less" : "Show more"}
          </button>
        ) : null}
      </div>

      {/* Metrics + why chips */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
          <span className="flex items-center gap-1">
            <Heart className="size-3.5" /> {compact(card.metrics.like)}
          </span>
          <span className="flex items-center gap-1">
            <Repeat2 className="size-3.5" /> {compact(card.metrics.repost)}
          </span>
          <span className="flex items-center gap-1">
            <MessageCircle className="size-3.5" /> {compact(card.metrics.reply)}
          </span>
        </span>
        <WhyChips chips={card.why} />
      </div>

      {/* The judge's editorial reason — why this post is worth your reply */}
      {card.judgeRationale ? (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Sparkles className="mt-px size-3 shrink-0 text-primary/70" />
          <span className="italic">{card.judgeRationale}</span>
        </p>
      ) : null}

      {/* Inline draft (AI angles) */}
      {angles ? (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-2.5">
          <div className="flex flex-wrap gap-1.5">
            {angles.map((a, i) => (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  setChosen(i);
                  setBody(a.body);
                }}
                title={ANGLE_HINT[a.label]}
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  i === chosen
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-md border bg-background px-2.5 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground/70">Steer:</span>
            {["sharper", "add a number", "less formal", "more contrarian"].map((s) => (
              <button
                key={s}
                type="button"
                disabled={pending}
                onClick={() => regenerate(s)}
                className="rounded-full bg-background px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <span className={cn("text-[11px] tabular-nums", body.length > 280 ? "text-rose-500" : "text-muted-foreground/70")}>
              {body.length}/280
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" disabled={pending} onClick={() => regenerate()}>
                {pending && drafting ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                Regenerate
              </Button>
              <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={pending || !body.trim()} onClick={post}>
                Post on X <ExternalLink className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Actions */}
      {!angles ? (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={pending} onClick={handleDraft}>
              {pending && drafting ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
              Draft reply
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" disabled={pending} onClick={like}>
              <Heart className="size-3" /> Like
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={openOnX}>
              Open on X <ExternalLink className="size-3" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              disabled={pending}
              onClick={markReplied}
              title="Already replied on X — record it"
            >
              <Check className="size-3" /> Mark replied
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              disabled={pending || ideaSaved}
              onClick={writeAbout}
              title="Draft a post inspired by this"
            >
              <PenLine className="size-3" /> {ideaSaved ? "Saved" : "Write about this"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground"
              disabled={pending}
              onClick={dismiss}
              title="Dismiss"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="text-xs text-rose-500">{error}</p> : null}
    </div>
  );
}
