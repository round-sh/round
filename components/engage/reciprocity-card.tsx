"use client";

import * as React from "react";
import { CalendarPlus, Check, ExternalLink, Heart, MessageCircle, Quote, UserPlus, X } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { askForMeeting, clearReciprocity } from "@/app/(app)/engage/actions";
import type { ReciprocityCardDTO } from "./types";
import { WarmthBadge } from "./warmth-badge";

const TYPE_META: Record<string, { icon: React.ComponentType<{ className?: string }>; verb: string }> = {
  like: { icon: Heart, verb: "liked your post" },
  reply: { icon: MessageCircle, verb: "replied to you" },
  quote: { icon: Quote, verb: "quoted you" },
  mention: { icon: MessageCircle, verb: "mentioned you" },
  follow: { icon: UserPlus, verb: "followed you" },
};

function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const secs = (Date.now() - Date.parse(iso)) / 1000;
  if (Number.isNaN(secs)) return "";
  if (secs < 3600) return `${Math.max(1, Math.round(secs / 60))}m`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h`;
  return `${Math.round(secs / 86400)}d`;
}

/**
 * A "who noticed you" card — the highest-leverage signal for the raise. Leads
 * with the reciprocity verb ("@x liked your post 2h ago — reply while you're top
 * of mind") and a one-click reply on X.
 */
export function ReciprocityCard({
  card,
  focused,
  onResolve,
  onOpenInvestor,
}: {
  card: ReciprocityCardDTO;
  focused: boolean;
  onResolve: (id: number) => void;
  onOpenInvestor: (investorId: number) => void;
}) {
  const [pending, startTransition] = React.useTransition();
  const [asked, setAsked] = React.useState(false);
  const meta = TYPE_META[card.type] ?? TYPE_META.mention;
  const Icon = meta.icon;
  const label = card.authorName ?? (card.authorHandle ? `@${card.authorHandle}` : "Someone");

  const ask = () => {
    if (card.investorId == null) return;
    startTransition(async () => {
      const res = await askForMeeting(card.investorId!);
      if (res.ok) setAsked(true);
    });
  };

  const reply = () => {
    const url = card.postId
      ? `https://x.com/intent/post?in_reply_to=${card.postId}`
      : card.url ?? (card.authorHandle ? `https://x.com/${card.authorHandle}` : null);
    if (url) window.open(url, "_blank", "noopener");
    onResolve(card.id);
    startTransition(() => {
      void clearReciprocity(card.id);
    });
  };

  const dismiss = () => {
    onResolve(card.id);
    startTransition(() => {
      void clearReciprocity(card.id);
    });
  };

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors",
        card.replyBack && "ring-1 ring-emerald-500/30",
        focused && "ring-2 ring-primary/40",
      )}
    >
      <button
        type="button"
        onClick={() => (card.investorId != null ? onOpenInvestor(card.investorId) : reply())}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span className="relative shrink-0">
          <InvestorAvatarClient name={label} logoSrc={card.logoSrc} />
          <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Icon className="size-2.5" />
          </span>
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{label}</span>
            {card.isInvestor && card.tier ? (
              <span className="shrink-0 rounded bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
                {card.tier}-tier
              </span>
            ) : null}
            {card.replyBack ? (
              <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-px text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                conversation is live
              </span>
            ) : (
              <WarmthBadge stage={card.warmthStage} className="shrink-0" />
            )}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {meta.verb}
            {card.createdAtISO ? ` · ${relativeTime(card.createdAtISO)}` : ""}
            {card.text ? ` — "${card.text.replace(/\s+/g, " ").slice(0, 60)}"` : ""}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        {card.replyBack && card.investorId != null ? (
          <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={pending || asked} onClick={ask}>
            {asked ? (
              <>
                <Check className="size-3" /> Added
              </>
            ) : (
              <>
                <CalendarPlus className="size-3" /> Ask for meeting
              </>
            )}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={card.replyBack ? "ghost" : "default"}
          className="h-7 gap-1 px-2.5 text-xs"
          disabled={pending}
          onClick={reply}
        >
          Reply <ExternalLink className="size-3" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-muted-foreground"
          disabled={pending}
          onClick={dismiss}
          title="Clear"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
