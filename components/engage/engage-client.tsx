"use client";

import * as React from "react";
import { motion } from "motion/react";
import { Heart, Loader2, PenLine, Sparkles } from "lucide-react";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { Button } from "@/components/ui/button";
import { isTypingTarget } from "@/hooks/use-keydown-listener";
import { transition } from "@/lib/motion";

import { clearReciprocity, dismissPost, generatePostIdea, markPostSeen } from "@/app/(app)/engage/actions";
import { BriefingHeader } from "./briefing-header";
import { EngageCard } from "./engage-card";
import { EngageEmpty } from "./engage-empty";
import { PostIdeaCard } from "./post-idea-card";
import { ReciprocityCard } from "./reciprocity-card";
import { RefreshButton } from "./refresh-button";
import { TopicsList } from "./topics-list";
import type { EngageData } from "./types";

/** A flat, ordered handle for keyboard navigation across all interactive cards. */
type FlatItem = { key: string; kind: "rec" | "post"; recId?: number; postId?: string; url: string | null };

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string | null;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-heading text-[15px] font-normal text-foreground">{title}</h2>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

/**
 * The Engage shell: owns optimistic removal, keyboard nav (j/k move · o open · x
 * dismiss), the investor detail sheet, and the finite "caught up" state. Sections
 * are rendered in leverage order; the page streams the data in.
 */
export function EngageClient({ data }: { data: EngageData }) {
  const [removedPosts, setRemovedPosts] = React.useState<ReadonlySet<string>>(new Set());
  const [removedRecs, setRemovedRecs] = React.useState<ReadonlySet<number>>(new Set());
  const [removedIdeas, setRemovedIdeas] = React.useState<ReadonlySet<number>>(new Set());
  const [openInvestorId, setOpenInvestorId] = React.useState<number | null>(null);
  const [focusKey, setFocusKey] = React.useState<string | null>(null);
  const [ideaPending, startIdea] = React.useTransition();
  const itemRefs = React.useRef(new Map<string, HTMLDivElement>());

  const resolvePost = React.useCallback((postId: string) => {
    setRemovedPosts((prev) => new Set(prev).add(postId));
  }, []);
  const resolveRec = React.useCallback((id: number) => {
    setRemovedRecs((prev) => new Set(prev).add(id));
  }, []);
  const resolveIdea = React.useCallback((id: number) => {
    setRemovedIdeas((prev) => new Set(prev).add(id));
  }, []);

  const reciprocity = data.reciprocity.filter((r) => !removedRecs.has(r.id));
  const sections = data.sections
    .map((s) => ({ ...s, cards: s.cards.filter((c) => !removedPosts.has(c.postId)) }))
    .filter((s) => s.cards.length > 0);
  const visibleCount = reciprocity.length + sections.reduce((n, s) => n + s.cards.length, 0);

  // Flat order for keyboard nav: reciprocity first, then each section's cards.
  // Recomputed every render (cheap); the keyboard handler reads it via a ref so
  // it subscribes once instead of re-binding on every list change.
  const order: FlatItem[] = [
    ...reciprocity.map((r) => ({ key: `r:${r.id}`, kind: "rec" as const, recId: r.id, url: r.url })),
    ...sections.flatMap((s) =>
      s.cards.map((c) => ({ key: `p:${c.postId}`, kind: "post" as const, postId: c.postId, url: c.url })),
    ),
  ];
  const orderRef = React.useRef(order);
  const focusRef = React.useRef(focusKey);
  React.useEffect(() => {
    orderRef.current = order;
    focusRef.current = focusKey;
  });

  const registerRef = React.useCallback((key: string, el: HTMLDivElement | null) => {
    if (el) itemRefs.current.set(key, el);
    else itemRefs.current.delete(key);
  }, []);

  React.useEffect(() => {
    if (focusKey) itemRefs.current.get(focusKey)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focusKey]);

  // Keyboard: j/k move, o open on X, x dismiss. Ignored while typing in a field.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const items = orderRef.current;
      if (!["j", "k", "o", "x"].includes(e.key) || items.length === 0) return;
      e.preventDefault();
      const cur = focusRef.current ? items.findIndex((i) => i.key === focusRef.current) : -1;

      if (e.key === "j") return setFocusKey(items[Math.min(items.length - 1, cur + 1)].key);
      if (e.key === "k") return setFocusKey(items[Math.max(0, cur === -1 ? 0 : cur - 1)].key);

      const item = cur >= 0 ? items[cur] : null;
      if (!item) return;
      if (e.key === "o" && item.url) {
        window.open(item.url, "_blank", "noopener");
        if (item.kind === "post" && item.postId) void markPostSeen(item.postId);
      }
      if (e.key === "x") {
        if (item.kind === "post" && item.postId) {
          resolvePost(item.postId);
          void dismissPost(item.postId);
        } else if (item.recId != null) {
          resolveRec(item.recId);
          void clearReciprocity(item.recId);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resolvePost, resolveRec]);

  const visibleIdeas = data.postIdeas.filter((i) => !removedIdeas.has(i.id));
  const showIdeas = visibleIdeas.length > 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 py-2">
      <BriefingHeader
        dateLabel={data.dateLabel}
        summary={data.summary}
        warmth={data.warmth}
        coverage={data.coverage}
        lastSyncedLabel={data.lastSyncedLabel}
        action={<RefreshButton />}
      />

      {data.everSynced && !data.selfHandleSet ? (
        <div className="flex items-start gap-2 rounded-lg border border-dashed bg-card/40 px-3 py-2.5 text-xs text-muted-foreground">
          <Heart className="mt-px size-3.5 shrink-0 text-primary" />
          <span>
            Add <span className="font-medium text-foreground">selfHandle</span> to{" "}
            <span className="font-medium text-foreground">company/x-feed.md</span> to light up{" "}
            <span className="font-medium text-foreground">&ldquo;who noticed you&rdquo;</span> — the highest-leverage
            signal for your raise.
          </span>
        </div>
      ) : null}

      {!data.everSynced ? (
        <EngageEmpty everSynced={false} warmth={data.warmth} selfHandleSet={data.selfHandleSet} />
      ) : (
        <>
          <TopicsList topics={data.topics} corpus={data.corpus} />

          {reciprocity.length > 0 ? (
            <Section title="Who noticed you" subtitle="Reciprocity — strike while you're top of mind.">
              {reciprocity.map((card, i) => (
                <motion.div
                  key={card.id}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...transition.enter, delay: i * 0.04 }}
                  ref={(el) => registerRef(`r:${card.id}`, el)}
                >
                  <ReciprocityCard
                    card={card}
                    focused={focusKey === `r:${card.id}`}
                    onResolve={resolveRec}
                    onOpenInvestor={setOpenInvestorId}
                  />
                </motion.div>
              ))}
            </Section>
          ) : null}

          {sections.map((section) => (
            <Section key={section.key} title={section.title} subtitle={section.subtitle}>
              {section.cards.map((card, i) => (
                <motion.div
                  key={card.postId}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...transition.enter, delay: i * 0.04 }}
                  ref={(el) => registerRef(`p:${card.postId}`, el)}
                >
                  <EngageCard
                    card={card}
                    aiEnabled={data.aiEnabled}
                    focused={focusKey === `p:${card.postId}`}
                    onResolve={resolvePost}
                    onOpenInvestor={setOpenInvestorId}
                  />
                </motion.div>
              ))}
            </Section>
          ))}

          {visibleCount === 0 ? (
            <EngageEmpty everSynced warmth={data.warmth} selfHandleSet={data.selfHandleSet} />
          ) : null}

          {(showIdeas || data.aiEnabled) && (
            <Section title="Worth writing about" subtitle="Turn what's trending in your network into your own post.">
              {visibleIdeas.map((idea) => (
                <PostIdeaCard key={idea.id} idea={idea} onResolve={resolveIdea} />
              ))}
              {data.aiEnabled ? (
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={ideaPending}
                    onClick={() =>
                      startIdea(() => {
                        void generatePostIdea();
                      })
                    }
                  >
                    {ideaPending ? <Loader2 className="size-3.5 animate-spin" /> : <PenLine className="size-3.5" />}
                    Draft a post idea
                  </Button>
                </div>
              ) : null}
            </Section>
          )}

          {visibleCount > 0 ? (
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground/70">
              <Sparkles className="size-3" />
              <kbd className="rounded bg-muted px-1">j</kbd>
              <kbd className="rounded bg-muted px-1">k</kbd> move ·{" "}
              <kbd className="rounded bg-muted px-1">o</kbd> open · <kbd className="rounded bg-muted px-1">x</kbd>{" "}
              dismiss
            </p>
          ) : null}
        </>
      )}

      <InvestorSheet
        key={openInvestorId ?? "engage-sheet-none"}
        investorId={openInvestorId}
        onOpenChange={(o) => {
          if (!o) setOpenInvestorId(null);
        }}
      />
    </div>
  );
}
