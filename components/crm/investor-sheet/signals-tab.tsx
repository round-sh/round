"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";
import {
  Check,
  Copy,
  ExternalLink,
  Heart,
  MessageCircle,
  RefreshCw,
  Repeat2,
  Sparkles,
} from "lucide-react";

import { refreshInvestorFeed, refreshInvestorSignals } from "@/app/(app)/crm/investors/actions";
import { draftReply, markEngaged } from "@/app/(app)/engage/actions";
import type { ReplyAngle } from "@/lib/ai/x-engagement";
import { Button } from "@/components/ui/button";
import { riseVariants, staggerContainer } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { FieldLabel, SuccessToast } from "./_field";
import { SignalsDigest } from "./signals-digest";
import type { InvestorDetail } from "./investor-sheet";

type FeedPost = InvestorDetail["feed"][number];
type Signal = InvestorDetail["signals"][number];

/** "3 days ago"-style label for the staleness line; null → "Never refreshed". */
function relativeTime(iso: string | null): string {
  if (!iso) return "Never refreshed";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "Never refreshed";
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "Refreshed just now";
  if (mins < 60) return `Refreshed ${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Refreshed ${hours}h ago`;
  const days = Math.round(hours / 24);
  return `Refreshed ${days}d ago`;
}

/** "2h" / "5d" / date — compact post age for the dense feed rows. */
function postAge(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d`;
  return iso.slice(0, 10);
}

/** 1234 → "1.2k" — compact engagement counts. */
function compact(n: number): string {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
}

function humanizeIntent(intent: string | null): string | null {
  if (!intent) return null;
  return intent.replace(/-/g, " ");
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Most-recent of a set of ISO timestamps (nulls ignored). */
function mostRecent(...isos: (string | null)[]): string | null {
  let best: string | null = null;
  for (const iso of isos) {
    if (!iso) continue;
    if (!best || iso > best) best = iso;
  }
  return best;
}

/** One X post in the merged feed, with an inline draft-a-reply affordance. */
function FeedPostRow({ post, aiEnabled }: { post: FeedPost; aiEnabled: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [pending, startTransition] = useTransition();
  const [angles, setAngles] = useState<ReplyAngle[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Persisted from the DB row (post.state), kept in local state so a "Mark
  // replied" click flips the badge immediately without a full sheet refetch.
  const [engaged, setEngaged] = useState(post.state === "engaged");
  const engagementType = post.engagementType;

  const text = post.text ?? "";
  const long = text.length > 240;
  const intent = humanizeIntent(post.judgeIntent ?? post.intent);

  function markReplied() {
    setEngaged(true); // optimistic
    startTransition(async () => {
      const res = await markEngaged(post.postId);
      if (!res.ok) {
        setEngaged(false);
        setError(res.error ?? "Couldn't mark replied.");
      }
    });
  }

  function generate() {
    startTransition(async () => {
      setError(null);
      const result = await draftReply(post.postId);
      if (!result.ok) setError(result.error ?? "Draft failed.");
      else setAngles(result.angles ?? []);
    });
  }

  async function copy(body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(body);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard blocked — the founder can still select the text */
    }
  }

  return (
    <motion.li
      variants={riseVariants}
      className="flex flex-col gap-2 rounded-lg border border-transparent px-2 py-2.5 transition-colors hover:border-border hover:bg-muted/40"
    >
      <div className="flex items-baseline gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground">𝕏</span>
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {post.authorName ?? (post.authorHandle ? `@${post.authorHandle}` : "Unknown")}
        </span>
        {post.authorName && post.authorHandle && (
          <span className="shrink-0 text-xs text-muted-foreground">@{post.authorHandle}</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {engaged && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-px text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="size-3" />
              {engagementType === "like" ? "Liked" : engagementType === "quote" ? "Quoted" : "Replied"}
            </span>
          )}
          <span className="text-xs tabular-nums text-muted-foreground">{postAge(post.createdAt)}</span>
        </span>
      </div>

      <p className={cn("whitespace-pre-wrap text-sm text-foreground", !expanded && long && "line-clamp-4")}>
        {text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="self-start text-xs text-muted-foreground hover:text-foreground"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {intent && (
          <span className="rounded bg-muted px-1.5 py-px font-medium text-muted-foreground">
            {intent}
          </span>
        )}
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Heart className="size-3" /> {compact(post.likeCount)}
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Repeat2 className="size-3" /> {compact(post.repostCount)}
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <MessageCircle className="size-3" /> {compact(post.replyCount)}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {aiEnabled && (
            <button
              type="button"
              disabled={pending}
              onClick={generate}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <Sparkles className={cn("size-3", pending && "animate-pulse")} />
              {pending ? "Drafting…" : angles ? "Redraft" : "Draft reply"}
            </button>
          )}
          {post.url && (
            <a
              href={post.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              <ExternalLink className="size-3" /> Open on X
            </a>
          )}
          {!engaged && (
            <button
              type="button"
              disabled={pending}
              onClick={markReplied}
              title="Already replied on X — record it"
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <Check className="size-3" /> Mark replied
            </button>
          )}
        </span>
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {angles && angles.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
          {angles.map((a) => (
            <div key={a.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <FieldLabel>{a.label}</FieldLabel>
                <button
                  type="button"
                  onClick={() => copy(a.body)}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Copy className="size-3" /> {copied === a.body ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="whitespace-pre-wrap text-sm text-foreground">{a.body}</p>
            </div>
          ))}
        </div>
      )}
    </motion.li>
  );
}

/** One Exa source (news / announcement / post) in the merged feed. `n` is the
 *  digest citation number, so the [n] anchors keep resolving regardless of where
 *  the source lands in the merged ordering. */
function SignalRow({ signal, n }: { signal: Signal; n: number }) {
  const host = hostOf(signal.url);
  return (
    <motion.li
      variants={riseVariants}
      id={`signal-${n}`}
      className="flex flex-col gap-1 rounded-lg border border-transparent px-2 py-2.5 transition-colors hover:border-border hover:bg-muted/40"
    >
      <div className="flex items-baseline gap-2">
        <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">[{n}]</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {signal.publishedAt?.slice(0, 10) ?? "—"}
        </span>
        {signal.kind && (
          <span className="shrink-0 rounded bg-muted px-1.5 py-px text-xs font-medium text-muted-foreground">
            {signal.kind}
          </span>
        )}
      </div>
      {signal.url ? (
        <a
          href={signal.url}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex items-start gap-1 text-sm font-medium text-foreground hover:underline"
        >
          <span className="min-w-0">{signal.title}</span>
          <ExternalLink className="mt-1 size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </a>
      ) : (
        <p className="text-sm font-medium text-foreground">{signal.title}</p>
      )}
      {signal.snippet && <p className="line-clamp-2 text-xs text-muted-foreground">{signal.snippet}</p>}
      {host && <p className="text-xs text-muted-foreground">{host}</p>}
    </motion.li>
  );
}

/**
 * The live research surface — one consolidated view of an investor's world:
 * Claude's executive digest over the cited Exa source feed (news, deals,
 * announcements) AND their X feed (the firm's + every contact's recent posts and
 * replies), merged into a single recency-first stream. One refresh pulls both
 * (whichever keys are configured). Read-only; refreshes never touch founder
 * content or the git snapshot. The body cascades in on tab switch.
 */
export function SignalsTab({ detail, refresh }: { detail: InvestorDetail; refresh: () => void }) {
  const inv = detail.investor;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [refreshed, setRefreshed] = useState<string | null>(null);

  const { exa, anthropic, x } = detail.capabilities;
  // Only attempt an X pull when there's actually a handle to pull (the firm's or
  // a contact's) — so a handle-less investor never surfaces a feed error.
  const hasXHandle = Boolean(inv.xHandle) || detail.contacts.some((c) => c.xHandle);
  const canRefresh = exa || (x && hasXHandle);

  const lastFetch = mostRecent(inv.signalsFetchedAt, inv.feedFetchedAt);
  const hasFetched = lastFetch != null;
  // ISO strings compare lexicographically, so this is a real "older than".
  const digestStale =
    inv.signalsDigest != null &&
    inv.signalsDigestAt != null &&
    inv.signalsFetchedAt != null &&
    inv.signalsDigestAt < inv.signalsFetchedAt;

  // Merge Exa sources + X posts into one recency-first stream. Each signal keeps
  // its index in `detail.signals` as the citation number `n`, so the digest's
  // [n] anchors resolve no matter where the source lands in the merged order.
  const items = [
    ...detail.signals.map((signal, i) => ({
      key: `s-${signal.id}`,
      date: Date.parse(signal.publishedAt ?? signal.fetchedAt ?? "") || 0,
      node: <SignalRow key={`s-${signal.id}`} signal={signal} n={i + 1} />,
    })),
    ...detail.feed.map((post) => ({
      key: `p-${post.postId}`,
      date: Date.parse(post.createdAt ?? post.fetchedAt ?? "") || 0,
      node: <FeedPostRow key={`p-${post.postId}`} post={post} aiEnabled={anthropic} />,
    })),
  ].sort((a, b) => b.date - a.date);

  function onRefresh() {
    startTransition(async () => {
      setError(null);
      setWarning(null);
      setRefreshed(null);
      const errs: string[] = [];
      const warns: string[] = [];
      if (exa) {
        const r = await refreshInvestorSignals(inv.id);
        if (!r.ok) errs.push(r.error ?? "Signals refresh failed.");
        else if (r.warning) warns.push(r.warning);
      }
      if (x && hasXHandle) {
        const r = await refreshInvestorFeed(inv.id);
        if (!r.ok) errs.push(r.error ?? "Feed refresh failed.");
        else if (r.warning) warns.push(r.warning);
      }
      if (errs.length) setError(errs.join(" "));
      if (warns.length) setWarning(warns.join(" "));
      if (!errs.length && !warns.length) setRefreshed("Up to date");
      refresh();
    });
  }

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-3"
    >
      <motion.div variants={riseVariants} className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{relativeTime(lastFetch)}</p>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 text-xs"
          disabled={pending || !canRefresh}
          onClick={onRefresh}
        >
          <RefreshCw className={`size-3 ${pending ? "animate-spin" : ""}`} />
          {pending ? "Refreshing…" : "Refresh"}
        </Button>
      </motion.div>

      <SuccessToast message={refreshed} onDismiss={() => setRefreshed(null)} />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {warning && <p className="text-xs text-muted-foreground">{warning}</p>}

      {inv.signalsDigest && (
        <motion.div
          variants={riseVariants}
          className="flex flex-col gap-2 rounded-xl border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-heading text-[15px] font-normal text-foreground">
              <Sparkles className="size-3.5 text-primary" />
              Claude&rsquo;s read
            </h3>
            {digestStale && (
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                Predates latest signals
              </span>
            )}
          </div>
          <SignalsDigest content={inv.signalsDigest} />
        </motion.div>
      )}

      {exa && !anthropic && detail.signals.length > 0 && (
        <motion.p
          variants={riseVariants}
          className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground"
        >
          Add <code className="font-mono">ANTHROPIC_API_KEY</code> to{" "}
          <code className="font-mono">.env.local</code> to get an executive digest of these signals.
        </motion.p>
      )}

      {items.length > 0 ? (
        <motion.div variants={riseVariants} className="flex flex-col gap-1">
          <FieldLabel>Recent activity</FieldLabel>
          <motion.ul variants={staggerContainer} className="flex flex-col gap-1">
            {items.map((it) => it.node)}
          </motion.ul>
        </motion.div>
      ) : (
        <motion.p
          variants={riseVariants}
          className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground"
        >
          {!canRefresh
            ? "Add EXA_API_KEY (news, deals, announcements) or X_API_BEARER_TOKEN (their X feed) to .env.local to pull live activity."
            : hasFetched
              ? "Nothing new in their world yet — refresh to pull recent news, posts, and their X feed."
              : "No activity yet — refresh to pull recent news, posts, and their X feed."}
        </motion.p>
      )}

      {/* Per-source nudges when a key is missing but the other source has data. */}
      {!exa && items.length > 0 && (
        <motion.p variants={riseVariants} className="text-xs text-muted-foreground">
          Add <code className="font-mono">EXA_API_KEY</code> for news, deals, and announcements too.
        </motion.p>
      )}
      {!x && items.length > 0 && (
        <motion.p variants={riseVariants} className="text-xs text-muted-foreground">
          Add <code className="font-mono">X_API_BEARER_TOKEN</code> to fold in their X feed.
        </motion.p>
      )}
    </motion.div>
  );
}
