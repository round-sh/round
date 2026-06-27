"use client";

import * as React from "react";
import { ChevronRight, ExternalLink, Loader2, PenLine, RefreshCw, TrendingUp, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { dismissTopic, draftTopicPost, refreshTopics } from "@/app/(app)/engage/actions";
import type { EngageCorpus, TopicDTO } from "./types";

/**
 * "Trending in your network" — a curated, LLM-synthesized topics list (like X's
 * Trending, but tailored to the founder's product). Collapsed to just the
 * headline by default; expand for the summary, who's discussing it, the posts
 * behind it, and a "draft a post" action. Each topic can be dismissed, and the
 * whole list refreshed on demand.
 */
function TopicRow({ topic, onResolve }: { topic: TopicDTO; onResolve: (id: number) => void }) {
  const [open, setOpen] = React.useState(false);
  const [pending, start] = React.useTransition();
  const [saved, setSaved] = React.useState(false);

  const draft = () =>
    start(async () => {
      const res = await draftTopicPost(topic.title, topic.summary);
      if (res.ok) setSaved(true);
    });

  const dismiss = () => {
    onResolve(topic.id); // optimistic
    start(() => {
      void dismissTopic(topic.id);
    });
  };

  return (
    <div className="rounded-xl border bg-card">
      {/* Collapsed: just the headline */}
      <div className="flex items-center gap-1.5 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronRight
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          />
          <span className="truncate font-heading text-sm font-normal text-foreground">{topic.title}</span>
        </button>
        <button
          type="button"
          onClick={dismiss}
          disabled={pending}
          title="Not interested"
          className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {open ? (
        <div className="flex flex-col gap-2 border-t px-3 pb-3 pt-2">
          {topic.summary ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{topic.summary}</p>
          ) : null}
          {topic.handles.length ? (
            <span className="text-[11px] text-muted-foreground/70">
              discussed by {topic.handles.slice(0, 3).map((h) => `@${h}`).join(" ")}
              {topic.handles.length > 3 ? ` +${topic.handles.length - 3}` : ""}
            </span>
          ) : null}
          <div className="flex">
            <button
              type="button"
              onClick={draft}
              disabled={pending || saved}
              title="Draft a founder-voice post about this topic"
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              {pending && !saved ? <Loader2 className="size-3 animate-spin" /> : <PenLine className="size-3" />}
              {saved ? "Drafted" : "Draft a post"}
            </button>
          </div>
          {topic.samplePosts.length ? (
            <ul className="divide-y rounded-lg border">
              {topic.samplePosts.map((p, i) => (
                <li key={i} className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                  <span className="shrink-0 font-medium text-muted-foreground">@{p.handle ?? "?"}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground/80">
                    {p.text.replace(/\s+/g, " ")}
                  </span>
                  {p.url ? (
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-primary"
                      aria-label="Open on X"
                    >
                      <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function TopicsList({ topics, corpus }: { topics: TopicDTO[]; corpus: EngageCorpus }) {
  const [removed, setRemoved] = React.useState<ReadonlySet<number>>(new Set());
  const [refreshing, startRefresh] = React.useTransition();

  const resolve = React.useCallback((id: number) => setRemoved((prev) => new Set(prev).add(id)), []);
  const refresh = () =>
    startRefresh(async () => {
      await refreshTopics();
      setRemoved(new Set());
    });

  const visible = topics.filter((t) => !removed.has(t.id));
  if (topics.length === 0 && corpus.posts === 0) return null;

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrendingUp className="size-4 text-primary" />
          <h2 className="font-heading text-[15px] font-normal text-foreground">Trending in your network</h2>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          title="Refresh topics"
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
        </button>
      </div>

      {visible.length ? (
        <div className="flex flex-col gap-2">
          {visible.map((t) => (
            <TopicRow key={t.id} topic={t} onResolve={resolve} />
          ))}
        </div>
      ) : refreshing ? (
        <p className="text-xs text-muted-foreground">Refreshing topics…</p>
      ) : topics.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          All topics cleared.{" "}
          <button type="button" onClick={refresh} className="text-primary hover:underline">
            Refresh
          </button>{" "}
          to regenerate.
        </p>
      ) : null}

      <p className="text-xs leading-relaxed text-muted-foreground/70">
        Synthesized from {corpus.posts} {corpus.posts === 1 ? "post" : "posts"} by {corpus.authors}{" "}
        {corpus.authors === 1 ? "account" : "accounts"} in your network over the last {corpus.days} days.
      </p>
    </section>
  );
}
