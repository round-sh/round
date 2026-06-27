import { eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import { agentActions, communications, meetings } from "../../db/schema";

/**
 * External ids already accounted for in this workspace for a sync source —
 * synced rows in EITHER activity lane (meetings + communications) plus every
 * `meeting.create` / `email.log` proposal ever made for the source, in ANY
 * status. Both lanes are scanned because a MatCap intro is logged as a meeting
 * OR a communication depending on its status, and a re-sync must skip it
 * whichever lane it landed in. Pending means already queued, applied means done,
 * and rejected means the founder said no: a rejected intro/note/booking must
 * never be re-proposed on the next sync.
 */
export function knownExternalIds(source: "granola" | "calcom" | "matcap"): Set<string> {
  const known = new Set<string>();

  const meetingRows = db
    .select({ externalId: meetings.externalId })
    .from(meetings)
    .where(eq(meetings.source, source))
    .all();
  for (const r of meetingRows) if (r.externalId) known.add(r.externalId);

  const commRows = db
    .select({ externalId: communications.externalId })
    .from(communications)
    .where(eq(communications.source, source))
    .all();
  for (const r of commRows) if (r.externalId) known.add(r.externalId);

  const proposals = db
    .select({ kind: agentActions.kind, payload: agentActions.payload })
    .from(agentActions)
    .where(inArray(agentActions.kind, ["meeting.create", "email.log"]))
    .all();
  for (const p of proposals) {
    try {
      // meeting.create carries `meeting`, email.log carries `email`; both hold
      // the same { source, externalId } provenance pair.
      const parsed = JSON.parse(p.payload) as {
        meeting?: Record<string, unknown>;
        email?: Record<string, unknown>;
      };
      const activity = p.kind === "meeting.create" ? parsed.meeting : parsed.email;
      if (activity?.source === source && typeof activity.externalId === "string") {
        known.add(activity.externalId);
      }
    } catch {
      /* ignore unparseable rows */
    }
  }

  return known;
}

/**
 * External ids carried on `investors.add` proposals (any status) — the MatCap
 * sync stamps a `matcapId` on each new-prospect add so a re-run doesn't queue a
 * second add for the same advisor record before the first is reviewed, and a
 * rejected add stays rejected. Distinct from {@link knownExternalIds}, which
 * tracks ids already logged as meetings: a prospect we ADD this run should still
 * get its intro meeting logged on the NEXT run once it matches.
 */
export function knownInvestorAddExternalIds(): Set<string> {
  const known = new Set<string>();
  const proposals = db
    .select({ payload: agentActions.payload })
    .from(agentActions)
    .where(eq(agentActions.kind, "investors.add"))
    .all();
  for (const p of proposals) {
    try {
      const id = (JSON.parse(p.payload) as { matcapId?: unknown }).matcapId;
      if (typeof id === "string") known.add(id);
    } catch {
      /* ignore unparseable rows */
    }
  }
  return known;
}
