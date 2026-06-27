/**
 * Minimal client for the Cal.com API v2 (https://cal.com/docs/api-reference).
 * Same shape as lib/granola/client.ts: lazy key from the environment, helpful
 * error when missing. The `cal-api-version` header is REQUIRED and pinned —
 * a wrong value 400s, so surface the response body when that happens.
 */

const BASE_URL = "https://api.cal.com/v2";
const API_VERSION = "2026-05-01"; // per cal.com/docs/api-reference/v2/bookings/get-all-bookings

export type CalBookingStatus = "upcoming" | "recurring" | "past" | "cancelled" | "unconfirmed";

export type CalBooking = {
  uid: string;
  title?: string | null;
  description?: string | null;
  start: string;
  end?: string | null;
  status?: string | null; // accepted | cancelled | rejected | pending
  attendees?: { name?: string | null; email?: string | null }[] | null;
  hosts?: { name?: string | null; email?: string | null }[] | null;
  eventType?: { id?: number; slug?: string | null } | null;
};

type ListBookingsResponse = {
  data?: CalBooking[];
  pagination?: { hasMore?: boolean; nextCursor?: string | null } | null;
};

export function hasCalcomKey(): boolean {
  return Boolean((process.env.CALCOM_API_KEY ?? process.env.CAL_API_KEY)?.trim());
}

function apiKey(): string {
  // CAL_API_KEY accepted as an alias — it's the name people reach for first.
  const key = (process.env.CALCOM_API_KEY ?? process.env.CAL_API_KEY)?.trim();
  if (!key) {
    throw new Error(
      "CALCOM_API_KEY is not set. Add it to .env.local (the round CLI loads it) " +
        "or `export CALCOM_API_KEY=...`. Create one at app.cal.com → Settings → " +
        "Developer → API keys.",
    );
  }
  return key;
}

/**
 * All bookings for a status, paginating on the response cursor. `afterStart`
 * (ISO) bounds the window for past bookings.
 */
export async function listBookings(params: {
  status: CalBookingStatus;
  afterStart?: string;
}): Promise<CalBooking[]> {
  const all: CalBooking[] = [];
  let cursor: string | undefined;

  for (;;) {
    const url = new URL(`${BASE_URL}/bookings`);
    url.searchParams.set("status", params.status);
    if (params.afterStart) url.searchParams.set("afterStart", params.afterStart);
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "cal-api-version": API_VERSION,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `Cal.com API ${res.status} on /bookings: ${body.slice(0, 300) || res.statusText}` +
          (res.status === 400 ? ` (check the cal-api-version header: ${API_VERSION})` : ""),
      );
    }

    const page = (await res.json()) as ListBookingsResponse;
    all.push(...(page.data ?? []));
    if (!page.pagination?.hasMore || !page.pagination.nextCursor) return all;
    cursor = page.pagination.nextCursor;
  }
}
