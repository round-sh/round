import { z } from "zod";

import { db } from "../../../../db";
import { communications, meetings } from "../../../../db/schema";
import { writeWorkspaceFileSync } from "../../../workspace/file-io";
import type { ProposalHandler, ProposalProvenance } from "../types";
import { bumpLastContact, syncProfile } from "../shared";

/**
 * `meeting.create` + `email.log` — the two "logged touch" kinds. A meeting goes
 * to the `meetings` table; a non-meeting touch (email, MatCap advisor intro) to
 * `communications`. Both write an optional on-disk note AT APPLY TIME (a
 * rejected proposal leaves no file), dedupe a double-approve via the unique
 * (source, externalId) index, and advance the investor's `lastContactAt` for a
 * past-dated inbound/undirected touch. Synced sources carry source + externalId
 * for idempotent re-syncs.
 */

const MeetingSchema = z
  .object({
    investorId: z.number().nullish(),
    date: z.string().nullish(),
    title: z.string().nullish(),
    attendees: z.string().nullish(),
    stage: z.string().nullish(),
    summary: z.string().nullish(),
    notes: z.string().nullish(),
    filePath: z.string().nullish(),
    source: z.string().nullish(),
    externalId: z.string().nullish(),
    noteContent: z.string().nullish(),
  })
  .passthrough();
type Meeting = z.infer<typeof MeetingSchema>;

const EmailSchema = z
  .object({
    investorId: z.number().nullish(),
    contactId: z.number().nullish(),
    direction: z.string().nullish(),
    subject: z.string().nullish(),
    snippet: z.string().nullish(),
    date: z.string().nullish(),
    source: z.string().nullish(),
    externalId: z.string().nullish(),
    filePath: z.string().nullish(),
    noteContent: z.string().nullish(),
  })
  .passthrough();
type Email = z.infer<typeof EmailSchema>;

/** Apply a meeting log (exported so `investors.add` can log its intro meeting). */
export function applyMeeting(meeting: Meeting): string {
  const source = meeting.source ?? "manual";
  const externalId = meeting.externalId ?? null;
  const filePath = meeting.filePath ?? null;
  const noteContent = meeting.noteContent ?? null;

  // Synced note markdown is written only here, at apply time — a rejected
  // proposal leaves no file behind. Written before the insert so a re-approve
  // that hits the unique index has already (idempotently) refreshed the file.
  let wroteNote = false;
  if (filePath && noteContent) {
    const res = writeWorkspaceFileSync(filePath, noteContent);
    if (!res.ok) throw new Error(`meeting.create: ${res.error}`);
    wroteNote = true;
  }

  let created: { id: number };
  try {
    [created] = db
      .insert(meetings)
      .values({
        investorId: meeting.investorId ?? null,
        date: meeting.date ?? null,
        title: meeting.title ?? null,
        attendees: meeting.attendees ?? null,
        stage: meeting.stage ?? null,
        summary: meeting.summary ?? null,
        notes: meeting.notes ?? null,
        filePath,
        source,
        externalId,
      })
      .returning({ id: meetings.id })
      .all();
  } catch (err) {
    // Double-approve of the same synced meeting: the unique (source, externalId)
    // index makes the second apply a no-op instead of a duplicate row.
    if (externalId && err instanceof Error && /UNIQUE/i.test(err.message)) {
      return `Meeting already exists for ${source}/${externalId}; skipped.`;
    }
    throw err;
  }

  // A logged past meeting is contact — keep the pipeline staleness shortcut
  // honest without a second proposal. Future meetings don't count as contact.
  const investorId = meeting.investorId ?? null;
  bumpLastContact(investorId, meeting.date ?? null);
  if (investorId) syncProfile(investorId);
  return `Logged meeting #${created.id}${wroteNote ? ` (wrote ${filePath})` : ""}.`;
}

/** Apply an email/communication log (exported so `investors.add` can log it). */
export function applyEmailLog(email: Email): string {
  const source = email.source ?? "gmail";
  const externalId = email.externalId ?? null;
  const filePath = email.filePath ?? null;
  const noteContent = email.noteContent ?? null;
  const direction = email.direction ?? null;

  let wroteNote = false;
  if (filePath && noteContent) {
    const res = writeWorkspaceFileSync(filePath, noteContent);
    if (!res.ok) throw new Error(`email.log: ${res.error}`);
    wroteNote = true;
  }

  let created: { id: number };
  try {
    [created] = db
      .insert(communications)
      .values({
        investorId: email.investorId ?? null,
        contactId: email.contactId ?? null,
        direction,
        subject: email.subject ?? null,
        snippet: email.snippet ?? null,
        date: email.date ?? null,
        source,
        externalId,
        filePath,
      })
      .returning({ id: communications.id })
      .all();
  } catch (err) {
    if (externalId && err instanceof Error && /UNIQUE/i.test(err.message)) {
      return `Email already logged for ${source}/${externalId}; skipped.`;
    }
    throw err;
  }

  const investorId = email.investorId ?? null;
  if (direction !== "outbound") bumpLastContact(investorId, email.date ?? null);
  if (investorId) syncProfile(investorId);
  return `Logged email #${created.id}${wroteNote ? ` (wrote ${filePath})` : ""}.`;
}

/** Stable (source, externalId) key so a re-sync collapses to the pending row. */
function syncedDedupeKey(o: { source?: string | null; externalId?: string | null } | undefined): string | null {
  return o && typeof o.source === "string" && typeof o.externalId === "string"
    ? JSON.stringify([o.source, o.externalId])
    : null;
}

function meetingProvenance(source: string | null | undefined): ProposalProvenance {
  if (source === "granola") return "granola";
  if (source === "calcom") return "calcom";
  if (source === "gcal") return "gcal";
  if (source === "matcap") return "matcap";
  return null;
}

export const meetingCreateHandler: ProposalHandler<{ meeting: Meeting }> = {
  kind: "meeting.create",
  label: "Meeting",
  schema: z.object({ meeting: MeetingSchema }),
  apply: (p) => applyMeeting(p.meeting),
  dedupeKey: (p) => syncedDedupeKey(p.meeting),
  provenance: (p) => meetingProvenance(p.meeting?.source),
  investorId: (p) => p.meeting?.investorId ?? null,
};

export const emailLogHandler: ProposalHandler<{ email: Email }> = {
  kind: "email.log",
  label: "Email",
  schema: z.object({ email: EmailSchema }),
  apply: (p) => applyEmailLog(p.email),
  dedupeKey: (p) => syncedDedupeKey(p.email),
  // Gmail for real email, MatCap for an advisor intro that's contact activity.
  provenance: (p) => (p.email?.source === "gmail" ? "gmail" : p.email?.source === "matcap" ? "matcap" : null),
  investorId: (p) => p.email?.investorId ?? null,
};
