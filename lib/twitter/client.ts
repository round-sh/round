/**
 * Minimal client for the X (Twitter) API v2. Same shape as lib/calcom/client.ts:
 * lazy bearer token from the environment, a helpful error when missing, typed
 * wrappers over the read endpoints the Engage feed actually uses.
 *
 * READ-ONLY by design. The token is an app-only Bearer (no user context), so we
 * never call a write/like/reply endpoint — engagement is draft + open-on-X. The
 * endpoints here are all GETs over public data that app-only Bearer can read:
 * list tweets, recent search, a user's mentions/timeline, user lookups,
 * followers, and the likers of a post.
 *
 * COST AWARENESS. X is pay-per-read ($/post). Every paginating call takes a
 * {@link ReadBudget}; it stops fetching more pages once the budget is exhausted
 * (returning what it has, `truncated: true`) rather than running up the bill.
 * Callers persist `budget.used` into the monthly ledger (xReadUsage).
 */

const BASE_URL = "https://api.x.com/2";

// Default field selections, shared across the tweet/user endpoints so every post
// we cache carries the metrics + entities the ranker and UI need.
const TWEET_FIELDS =
  "created_at,public_metrics,lang,entities,referenced_tweets,author_id,conversation_id";
const USER_FIELDS = "username,name,description,public_metrics,verified";
const EXPANSIONS = "author_id";

export function hasTwitterKey(): boolean {
  return Boolean((process.env.X_API_BEARER_TOKEN ?? process.env.TWITTER_BEARER_TOKEN)?.trim());
}

function apiKey(): string {
  // TWITTER_BEARER_TOKEN accepted as an alias — both names are in common use.
  const key = (process.env.X_API_BEARER_TOKEN ?? process.env.TWITTER_BEARER_TOKEN)?.trim();
  if (!key) {
    throw new Error(
      "X_API_BEARER_TOKEN is not set. Add it to .env.local (the round CLI loads it) " +
        "or `export X_API_BEARER_TOKEN=...`. Create one at developer.x.com → your app → Keys and tokens.",
    );
  }
  return key;
}

/** Typed shapes the rest of Engage consumes — flattened from the v2 envelope. */
export type XTweetMetrics = {
  like: number;
  reply: number;
  repost: number;
  quote: number;
  impression?: number;
};

export type XPostData = {
  id: string;
  authorId: string | null;
  authorHandle: string | null;
  authorName: string | null;
  text: string;
  createdAt: string | null;
  lang: string | null;
  metrics: XTweetMetrics;
  links: string[];
  conversationId: string | null;
  isReply: boolean;
  isQuote: boolean;
  /** The post this one replies to (referenced_tweets replied_to), if any. */
  repliedToId: string | null;
  /** The post this one quotes (referenced_tweets quoted), if any. */
  quotedId: string | null;
};

export type XUser = {
  id: string;
  username: string;
  name: string | null;
  description: string | null;
  followers: number | null;
  verified: boolean;
};

/**
 * A per-run read budget. `remaining` is how many more posts we may read this run
 * before the monthly cap (xReadUsage vs config.monthlyReadBudget) is hit; `used`
 * accumulates what we actually read so the caller can persist it. A budget of
 * `Infinity` disables the guard (used by `--budget 0`-style overrides off).
 */
export class ReadBudget {
  used = 0;
  truncated = false;
  constructor(public remaining: number) {}

  /** Whether there's room to read at least one more page. */
  canRead(): boolean {
    if (this.remaining <= 0) {
      this.truncated = true;
      return false;
    }
    return true;
  }

  /** Record `n` posts read against the budget. */
  spend(n: number): void {
    this.used += n;
    this.remaining -= n;
  }
}

type TweetEnvelope = {
  data?: RawTweet[];
  includes?: { users?: RawUser[] };
  meta?: { next_token?: string; result_count?: number; newest_id?: string };
  errors?: { detail?: string; title?: string }[];
};

type RawTweet = {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  lang?: string;
  conversation_id?: string;
  public_metrics?: {
    like_count?: number;
    reply_count?: number;
    retweet_count?: number;
    quote_count?: number;
    impression_count?: number;
  };
  entities?: { urls?: { expanded_url?: string; unwound_url?: string }[] };
  referenced_tweets?: { type: "retweeted" | "quoted" | "replied_to"; id: string }[];
};

type RawUser = {
  id: string;
  username: string;
  name?: string;
  description?: string;
  verified?: boolean;
  public_metrics?: { followers_count?: number };
};

/**
 * One GET against the v2 API. Handles 429 by sleeping until the rate-limit
 * window resets (capped attempts) — distinct from the monthly read budget, which
 * is a spend cap, not a rate window. Surfaces the response body on other errors.
 */
async function xGet(path: string, params: Record<string, string | undefined>): Promise<TweetEnvelope> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
    });

    if (res.status === 429 && attempt < 2) {
      const reset = Number(res.headers.get("x-rate-limit-reset"));
      const waitMs = reset ? Math.max(0, reset * 1000 - Date.now()) : 5000;
      // Cap the wait so a misconfigured reset header can't hang a sync forever.
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 60_000)));
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`X API ${res.status} on ${path}: ${body.slice(0, 300) || res.statusText}`);
    }
    return (await res.json()) as TweetEnvelope;
  }
}

/** Flatten a v2 tweet envelope into our typed posts, joining author from `includes`. */
function flattenTweets(env: TweetEnvelope): XPostData[] {
  const usersById = new Map<string, RawUser>();
  for (const u of env.includes?.users ?? []) usersById.set(u.id, u);

  return (env.data ?? []).map((t) => {
    const author = t.author_id ? usersById.get(t.author_id) : undefined;
    const m = t.public_metrics ?? {};
    const refs = t.referenced_tweets ?? [];
    return {
      id: t.id,
      authorId: t.author_id ?? null,
      authorHandle: author?.username ?? null,
      authorName: author?.name ?? null,
      text: t.text,
      createdAt: t.created_at ?? null,
      lang: t.lang ?? null,
      metrics: {
        like: m.like_count ?? 0,
        reply: m.reply_count ?? 0,
        repost: m.retweet_count ?? 0,
        quote: m.quote_count ?? 0,
        impression: m.impression_count,
      },
      links: (t.entities?.urls ?? [])
        .map((u) => u.unwound_url ?? u.expanded_url)
        .filter((u): u is string => Boolean(u)),
      conversationId: t.conversation_id ?? null,
      isReply: refs.some((r) => r.type === "replied_to"),
      isQuote: refs.some((r) => r.type === "quoted"),
      repliedToId: refs.find((r) => r.type === "replied_to")?.id ?? null,
      quotedId: refs.find((r) => r.type === "quoted")?.id ?? null,
    };
  });
}

/**
 * Page through a tweets endpoint under a read budget. Stops when there are no
 * more pages, the per-call page cap is reached, or the budget is exhausted.
 * `excludeRetweets` filters bare RTs client-side (search already excludes them
 * via the query; timelines need the filter).
 */
async function pageTweets(
  path: string,
  baseParams: Record<string, string | undefined>,
  budget: ReadBudget,
  opts: { maxPages?: number } = {},
): Promise<XPostData[]> {
  const { maxPages = 5 } = opts;
  const out: XPostData[] = [];
  let token: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    if (!budget.canRead()) break;
    const env = await xGet(path, {
      ...baseParams,
      "tweet.fields": TWEET_FIELDS,
      "user.fields": USER_FIELDS,
      expansions: EXPANSIONS,
      max_results: "100",
      pagination_token: token,
    });
    const posts = flattenTweets(env);
    budget.spend(env.meta?.result_count ?? posts.length);
    out.push(...posts);
    token = env.meta?.next_token;
    if (!token) break;
  }
  return out;
}

/**
 * Tweets from an X List the founder owns — the workhorse pull. One request
 * returns up to 100 posts spanning every author on the list. `sinceId` returns
 * only posts newer than the last sync (keeps re-runs cheap).
 */
export function getListTweets(
  listId: string,
  budget: ReadBudget,
  opts: { sinceId?: string; maxPages?: number } = {},
): Promise<XPostData[]> {
  return pageTweets(`/lists/${listId}/tweets`, { since_id: opts.sinceId }, budget, opts);
}

/**
 * Recent search (7-day window). Used for topic/keyword pulls and `from:` author
 * batches when no List exists yet. The caller builds the boolean query (e.g.
 * `(from:a OR from:b) -is:retweet`); add `-is:retweet` to avoid paying for RTs.
 */
export function searchRecent(
  query: string,
  budget: ReadBudget,
  opts: { sinceId?: string; maxPages?: number } = {},
): Promise<XPostData[]> {
  return pageTweets(
    "/tweets/search/recent",
    { query, since_id: opts.sinceId },
    budget,
    { maxPages: opts.maxPages ?? 1 },
  );
}

/**
 * The founder's mentions — the reciprocity backbone ("who replied to / mentioned
 * me"). Cheap (owned reads). Needs the founder's numeric user id (resolve via
 * {@link lookupUsers} from the configured self handle).
 */
export function getOwnMentions(
  userId: string,
  budget: ReadBudget,
  opts: { sinceId?: string; maxPages?: number } = {},
): Promise<XPostData[]> {
  return pageTweets(`/users/${userId}/mentions`, { since_id: opts.sinceId }, budget, {
    maxPages: opts.maxPages ?? 1,
  });
}

/**
 * The founder's own recent posts (owned reads — cheap). Used to CONFIRM
 * engagement: a reply whose `repliedToId` matches a cached post proves the
 * founder engaged that post — even if they replied directly on X, not via the
 * app. Also powers reply-back detection for the warmth loop.
 */
export function getOwnTweets(
  userId: string,
  budget: ReadBudget,
  opts: { sinceId?: string; maxPages?: number; exclude?: string } = {},
): Promise<XPostData[]> {
  return pageTweets(
    `/users/${userId}/tweets`,
    { since_id: opts.sinceId, exclude: opts.exclude },
    budget,
    { maxPages: opts.maxPages ?? 1 },
  );
}

/** Users who liked one of the founder's posts (reciprocity). App-only readable. */
export async function getLikingUsers(postId: string, budget: ReadBudget): Promise<XUser[]> {
  if (!budget.canRead()) return [];
  const env = await xGet(`/tweets/${postId}/liking_users`, {
    "user.fields": USER_FIELDS,
    max_results: "100",
  });
  budget.spend((env as { meta?: { result_count?: number } }).meta?.result_count ?? 0);
  return flattenUsers(env as unknown as { data?: RawUser[] });
}

function flattenUsers(env: { data?: RawUser[] }): XUser[] {
  return (env.data ?? []).map((u) => ({
    id: u.id,
    username: u.username,
    name: u.name ?? null,
    description: u.description ?? null,
    followers: u.public_metrics?.followers_count ?? null,
    verified: Boolean(u.verified),
  }));
}

/**
 * Resolve handles (without "@") → user objects (id, follower count, bio). Used to
 * fill numeric ids + velocity baselines and to find the founder's own id. Batches
 * up to 100 per request; owned-read cheap, so not budgeted by post-reads.
 */
export async function lookupUsers(usernames: string[]): Promise<XUser[]> {
  const out: XUser[] = [];
  for (let i = 0; i < usernames.length; i += 100) {
    const batch = usernames.slice(i, i + 100);
    if (batch.length === 0) continue;
    const env = await xGet("/users/by", {
      usernames: batch.join(","),
      "user.fields": USER_FIELDS,
    });
    out.push(...flattenUsers(env as unknown as { data?: RawUser[] }));
  }
  return out;
}

/**
 * The founder's followers (owned reads — cheap). Mined for relevant industry
 * voices to propose tracking. Budgeted because the follower graph can be large.
 */
export async function getFollowers(
  userId: string,
  budget: ReadBudget,
  opts: { maxPages?: number } = {},
): Promise<XUser[]> {
  const { maxPages = 2 } = opts;
  const out: XUser[] = [];
  let token: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    if (!budget.canRead()) break;
    const env = (await xGet(`/users/${userId}/followers`, {
      "user.fields": USER_FIELDS,
      max_results: "100",
      pagination_token: token,
    })) as unknown as { data?: RawUser[]; meta?: { next_token?: string; result_count?: number } };
    budget.spend(env.meta?.result_count ?? env.data?.length ?? 0);
    out.push(...flattenUsers(env));
    token = env.meta?.next_token;
    if (!token) break;
  }
  return out;
}
