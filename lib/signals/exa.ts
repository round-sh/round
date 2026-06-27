import { getExa } from "@/lib/exa/client";
import type { Investor, NewInvestorSignal } from "@/db/schema";

/**
 * On-demand signal fetch for one investor — recent activity across the kinds
 * the digest cares about (news, fund announcements, deals, posts), pulled via
 * parallel synchronous Exa searches (not Websets, which are the bulk discovery
 * surface). Server-only.
 */

const LOOKBACK_MONTHS = 6;

export function hasExaKey(): boolean {
  return !!process.env.EXA_API_KEY?.trim();
}

/** Hostname of the investor's site, used to disambiguate common fund names. */
function siteHost(inv: Investor): string | null {
  const url = inv.website ?? inv.link;
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function descriptor(inv: Investor): string {
  return inv.type === "Angel" ? "angel investor" : "venture fund";
}

type SignalQuery = {
  kind: "fund-announcement" | "investment" | "news" | "post";
  cap: number;
  category?: "news";
  build: (inv: Investor, host: string | null) => string;
};

/**
 * One query per signal kind, ordered most-specific first so a story matching
 * two queries keeps the more specific kind when deduped by URL.
 */
const SIGNAL_QUERIES: SignalQuery[] = [
  {
    kind: "fund-announcement",
    cap: 3,
    category: "news",
    build: (inv, host) =>
      [`"${inv.name}"`, "closes new fund OR raises new fund OR fund announcement", host]
        .filter(Boolean)
        .join(" "),
  },
  {
    kind: "investment",
    cap: 4,
    category: "news",
    build: (inv, host) =>
      [`"${inv.name}"`, "leads investment round OR participates in funding round OR backs startup", host]
        .filter(Boolean)
        .join(" "),
  },
  {
    kind: "news",
    cap: 4,
    category: "news",
    build: (inv, host) => [`"${inv.name}"`, descriptor(inv), "news", host].filter(Boolean).join(" "),
  },
  {
    // Posts/essays/interviews live outside Exa's news category.
    kind: "post",
    cap: 3,
    build: (inv, host) =>
      [`"${inv.name}"`, "blog post OR essay OR investment thesis OR interview", host]
        .filter(Boolean)
        .join(" "),
  },
];

export async function fetchInvestorSignals(inv: Investor): Promise<NewInvestorSignal[]> {
  const since = new Date();
  since.setMonth(since.getMonth() - LOOKBACK_MONTHS);
  const startPublishedDate = since.toISOString().slice(0, 10);
  const host = siteHost(inv);

  const settled = await Promise.allSettled(
    SIGNAL_QUERIES.map((q) =>
      getExa().searchAndContents(q.build(inv, host), {
        numResults: q.cap,
        ...(q.category ? { category: q.category } : {}),
        startPublishedDate,
        text: { maxCharacters: 400 },
      }),
    ),
  );

  // One failed query shouldn't sink the refresh — only give up if all did.
  if (settled.every((s) => s.status === "rejected")) {
    const first = settled[0] as PromiseRejectedResult;
    throw first.reason instanceof Error ? first.reason : new Error(String(first.reason));
  }

  const seenUrls = new Set<string>();
  const signals: NewInvestorSignal[] = [];
  settled.forEach((s, i) => {
    if (s.status !== "fulfilled") return;
    for (const r of s.value.results) {
      if (!r.title) continue;
      if (r.url && seenUrls.has(r.url)) continue;
      if (r.url) seenUrls.add(r.url);
      signals.push({
        investorId: inv.id,
        source: "exa",
        kind: SIGNAL_QUERIES[i].kind,
        title: r.title,
        url: r.url ?? null,
        snippet: r.text?.trim() || null,
        publishedAt: r.publishedDate ?? null,
      });
    }
  });
  return signals;
}
