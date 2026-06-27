import { createProposal } from "../agent/proposals";
import { knownExternalIds } from "../integrations/dedupe";
import { type ExternalMeeting, type MatchResult } from "../integrations/match";
import type { SyncReport } from "../integrations/report";
import { runSync } from "../integrations/run-sync";
import { slugify } from "../workspace/paths";
import {
  getNote,
  listNotesSince,
  type GranolaNote,
  type GranolaNoteSummary,
} from "./client";

/**
 * Granola → workspace sync. Pulls recent notes, keeps only the ones whose
 * attendees/title match a CRM investor, and files each as a pending
 * `meeting.create` proposal carrying the rendered markdown note. Nothing is
 * written to the DB or disk here — the founder approves in the app, and apply
 * inserts the meetings row + writes `progress/<date>-<investor>-<id>.md`.
 *
 * Dedupe: note ids already present on a meetings row or in any prior
 * meeting.create proposal (pending/applied/rejected) are skipped before the
 * per-note detail fetch, so re-running the sync is cheap and idempotent.
 */

export type GranolaSyncOptions = {
  sinceDays?: number;
  dryRun?: boolean;
  /** Include the meeting transcript in the note markdown (can be large). */
  transcript?: boolean;
};

const SUMMARY_SNIPPET_CHARS = 200;
const TRANSCRIPT_CAP_CHARS = 50_000;

export async function syncGranola(opts: GranolaSyncOptions = {}): Promise<SyncReport> {
  const { sinceDays = 14, dryRun = false, transcript = false } = opts;
  const createdAfter = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();

  return runSync<GranolaNoteSummary, GranolaNote>({
    source: "granola",
    dryRun,
    fetchItems: () => listNotesSince(createdAfter),
    prefilter: (summaries) => {
      const known = knownExternalIds("granola");
      const candidates = summaries.filter((n) => !known.has(n.id));
      return { candidates, skippedKnown: summaries.length - candidates.length };
    },
    // Detail-fetch the note here (candidates only) and carry it through as `data`.
    toContext: async (summary) => {
      const note = await getNote(summary.id, { transcript });
      const external = toExternalMeeting(note);
      return {
        externalId: note.id,
        title: note.title ?? "Untitled meeting",
        date: (external.startISO ?? note.created_at).slice(0, 10),
        external,
        data: note,
      };
    },
    dispose: (ctx, match) => {
      if (!match) return { type: "unmatched" };
      return {
        type: "propose",
        item: { externalId: ctx.externalId, title: ctx.title, date: ctx.date, match },
        createProposal: () => proposeMeeting(ctx.data, ctx.external, match, ctx.date),
      };
    },
  });
}

function toExternalMeeting(note: GranolaNote): ExternalMeeting {
  // Note attendees ∪ calendar invitees — either side can be the only one populated.
  const attendees = new Map<string, { name?: string | null; email?: string | null }>();
  for (const a of note.attendees ?? []) {
    attendees.set((a.email ?? a.name ?? "").toLowerCase(), a);
  }
  for (const i of note.calendar_event?.invitees ?? []) {
    const key = (i.email ?? i.name ?? "").toLowerCase();
    if (key && !attendees.has(key)) attendees.set(key, i);
  }
  return {
    source: "granola",
    externalId: note.id,
    title: note.title ?? note.calendar_event?.event_title ?? null,
    startISO: note.calendar_event?.scheduled_start_time ?? note.created_at,
    attendees: [...attendees.values()],
    selfEmail: note.owner?.email ?? null,
  };
}

function proposeMeeting(
  note: GranolaNote,
  external: ExternalMeeting,
  match: MatchResult,
  date: string,
): number {
  const title = note.title ?? "Untitled meeting";
  const filePath = `progress/${date}-${slugify(match.investorName)}-${note.id.slice(-6)}.md`;
  const attendeeList = external.attendees
    .map((a) => (a.name && a.email ? `${a.name} <${a.email}>` : a.email ?? a.name ?? ""))
    .filter(Boolean)
    .join(", ");

  const body = note.summary_markdown?.trim() || note.summary_text?.trim() || "_No summary._";
  const summarySnippet = (note.summary_text?.trim() || stripMarkdown(body)).slice(
    0,
    SUMMARY_SNIPPET_CHARS,
  );

  const lines = [
    "---",
    "source: granola",
    `externalId: ${note.id}`,
    `investor: ${match.investorName} (#${match.investorId})`,
    `date: ${date}`,
    `attendees: ${attendeeList}`,
    `granola: ${note.web_url ?? ""}`,
    "---",
    "",
    `# ${title}`,
    "",
    body,
  ];
  const transcriptText = renderTranscript(note.transcript);
  if (transcriptText) lines.push("", "## Transcript", "", transcriptText);

  const future = external.startISO ? Date.parse(external.startISO) > Date.now() : false;

  return createProposal({
    kind: "meeting.create",
    summary:
      `Granola: log "${title}" (${date}) → ${match.investorName} — ` +
      `matched by ${match.reasons.join("; ")} (${match.confidence})`,
    payload: {
      meeting: {
        investorId: match.investorId,
        date,
        title,
        attendees: attendeeList,
        stage: future ? "Meeting set" : "Met",
        summary: summarySnippet,
        filePath,
        source: "granola",
        externalId: note.id,
        noteContent: `${lines.join("\n")}\n`,
      },
    },
    filesChanged: [filePath],
  });
}

/** Best-effort plain text from markdown, for the short proposal summary. */
function stripMarkdown(md: string): string {
  return md
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\[(.+?)\]\(.+?\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The transcript field's shape isn't pinned by the docs — render strings
 * as-is and segment arrays as "Speaker: text" lines, capped so a long call
 * can't blow up the proposal payload.
 */
function renderTranscript(t: unknown): string | null {
  if (!t) return null;
  let text: string;
  if (typeof t === "string") {
    text = t;
  } else if (Array.isArray(t)) {
    text = t
      .map((seg) => {
        if (typeof seg === "string") return seg;
        const s = seg as Record<string, unknown>;
        const speaker = s.speaker ?? s.source ?? null;
        const line = s.text ?? s.content ?? "";
        return speaker ? `${String(speaker)}: ${String(line)}` : String(line);
      })
      .filter(Boolean)
      .join("\n");
  } else {
    text = JSON.stringify(t, null, 2);
  }
  text = text.trim();
  if (!text) return null;
  return text.length > TRANSCRIPT_CAP_CHARS
    ? `${text.slice(0, TRANSCRIPT_CAP_CHARS)}\n\n_[transcript truncated]_`
    : text;
}
