import { createProposal } from "../agent/proposals";
import { knownExternalIds } from "../integrations/dedupe";
import { type ExternalMeeting } from "../integrations/match";
import type { SyncReport } from "../integrations/report";
import { runSync } from "../integrations/run-sync";
import { listBookings, type CalBooking } from "./client";

/**
 * Cal.com → workspace sync. Pulls upcoming bookings plus past bookings inside
 * the window, keeps the ones whose attendees/title match a CRM investor, and
 * files each as a pending `meeting.create` proposal — upcoming bookings log as
 * "Meeting set", past ones as "Met". Bookings carry no notes, so these are
 * DB-row-only meetings (no progress/ file). Same dedupe rules as Granola:
 * known (source, externalId) pairs — including rejected proposals — are
 * never re-proposed.
 */

export type CalcomSyncOptions = { sinceDays?: number; dryRun?: boolean };

export async function syncCalcom(opts: CalcomSyncOptions = {}): Promise<SyncReport> {
  const { sinceDays = 14, dryRun = false } = opts;
  const afterStart = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();

  return runSync<CalBooking>({
    source: "calcom",
    dryRun,
    fetchItems: async () => {
      const [upcoming, past] = [
        await listBookings({ status: "upcoming" }),
        await listBookings({ status: "past", afterStart }),
      ];
      // Union by uid (a booking near "now" can appear in both passes); drop
      // cancelled/rejected bookings — a meeting that won't happen isn't contact.
      const byUid = new Map<string, CalBooking>();
      for (const b of [...upcoming, ...past]) {
        if (b.status === "cancelled" || b.status === "rejected") continue;
        if (!byUid.has(b.uid)) byUid.set(b.uid, b);
      }
      return [...byUid.values()];
    },
    prefilter: (bookings) => {
      const known = knownExternalIds("calcom");
      const candidates = bookings.filter((b) => !known.has(b.uid));
      return { candidates, skippedKnown: bookings.length - candidates.length };
    },
    toContext: (booking) => ({
      externalId: booking.uid,
      title: booking.title ?? "Untitled booking",
      date: booking.start.slice(0, 10),
      external: {
        source: "calcom",
        externalId: booking.uid,
        title: booking.title ?? null,
        startISO: booking.start,
        attendees: booking.attendees ?? [],
        selfEmail: booking.hosts?.[0]?.email ?? null,
      } satisfies ExternalMeeting,
      data: undefined,
    }),
    dispose: (ctx, match) => {
      if (!match) return { type: "unmatched" };
      const booking = ctx.item;
      return {
        type: "propose",
        item: { externalId: ctx.externalId, title: ctx.title, date: ctx.date, match },
        createProposal: () => {
          const future = Date.parse(booking.start) > Date.now();
          const attendeeList = (booking.attendees ?? [])
            .map((a) => (a.name && a.email ? `${a.name} <${a.email}>` : a.email ?? a.name ?? ""))
            .filter(Boolean)
            .join(", ");
          return createProposal({
            kind: "meeting.create",
            summary:
              `Cal.com: log booking "${ctx.title}" (${ctx.date}) → ${match.investorName} — ` +
              `matched by ${match.reasons.join("; ")} (${match.confidence})`,
            payload: {
              meeting: {
                investorId: match.investorId,
                date: ctx.date,
                title: ctx.title,
                attendees: attendeeList,
                stage: future ? "Meeting set" : "Met",
                summary: booking.description?.trim()?.slice(0, 200) || null,
                source: "calcom",
                externalId: booking.uid,
              },
            },
          });
        },
      };
    },
  });
}
