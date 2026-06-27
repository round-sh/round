/**
 * Minimal client for the Granola public API (https://docs.granola.ai). Mirrors
 * the lib/exa/client.ts shape: lazy key from the environment, helpful error
 * when missing. List responses carry no attendees, so syncs do one detail
 * fetch per candidate note — the inter-request delay keeps us comfortably
 * under Granola's sustained rate limit (5 req/s; 429 on exceed).
 */

const BASE_URL = "https://public-api.granola.ai/v1";
const REQUEST_SPACING_MS = 250;

export type GranolaPerson = { name?: string | null; email?: string | null };

export type GranolaNoteSummary = {
  id: string; // "not_..."
  title: string | null;
  owner?: GranolaPerson | null;
  created_at: string;
  updated_at: string;
};

export type GranolaCalendarEvent = {
  event_title?: string | null;
  calendar_event_id?: string | null;
  organiser?: GranolaPerson | null;
  scheduled_start_time?: string | null;
  scheduled_end_time?: string | null;
  invitees?: { email?: string | null; name?: string | null }[] | null;
};

export type GranolaNote = GranolaNoteSummary & {
  attendees?: GranolaPerson[] | null;
  calendar_event?: GranolaCalendarEvent | null;
  summary_text?: string | null;
  summary_markdown?: string | null;
  web_url?: string | null;
  transcript?: unknown;
};

type ListNotesResponse = {
  notes: GranolaNoteSummary[];
  hasMore?: boolean;
  cursor?: string | null;
};

export function hasGranolaKey(): boolean {
  return Boolean(process.env.GRANOLA_API_KEY?.trim());
}

function apiKey(): string {
  const key = process.env.GRANOLA_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "GRANOLA_API_KEY is not set. Add it to .env.local (the round CLI loads it) " +
        "or `export GRANOLA_API_KEY=...`. Create a key in Granola → Settings → API.",
    );
  }
  return key;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** GET an API path; retries once with backoff on 429, throws on other errors. */
async function get<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
    });
    if (res.status === 429 && attempt === 0) {
      const retryAfter = Number(res.headers.get("retry-after")) || 2;
      await sleep(retryAfter * 1000);
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `Granola API ${res.status} on ${path}: ${body.slice(0, 300) || res.statusText}`,
      );
    }
    return (await res.json()) as T;
  }
}

/**
 * All note summaries created after `createdAfter` (ISO), paginating internally.
 * Note: Granola only returns notes that already have a generated summary +
 * transcript, so very recent meetings can lag a few minutes.
 */
export async function listNotesSince(createdAfter: string): Promise<GranolaNoteSummary[]> {
  const all: GranolaNoteSummary[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await get<ListNotesResponse>("/notes", {
      created_after: createdAfter,
      page_size: 30,
      cursor,
    });
    all.push(...(page.notes ?? []));
    if (!page.hasMore || !page.cursor) return all;
    cursor = page.cursor;
    await sleep(REQUEST_SPACING_MS);
  }
}

/** Full note (attendees, calendar event, summary; transcript on request). */
export async function getNote(id: string, opts: { transcript?: boolean } = {}): Promise<GranolaNote> {
  await sleep(REQUEST_SPACING_MS);
  return get<GranolaNote>(`/notes/${id}`, opts.transcript ? { include: "transcript" } : {});
}
