import { db } from "../../db";
import { investors, type Investor } from "../../db/schema";
import { createProposal } from "../agent/proposals";
import { STATUSES, type Status } from "../crm/stages";
import { knownExternalIds, knownInvestorAddExternalIds } from "../integrations/dedupe";
import { type ExternalMeeting, type MatchResult } from "../integrations/match";
import type { SyncReport } from "../integrations/report";
import { runSync } from "../integrations/run-sync";
import { findPossibleDuplicate, type PossibleDuplicate } from "../integrations/similarity";
import { slugify } from "../workspace/paths";
import { listMatcapInvestors, type MatcapInvestor } from "./client";

/**
 * MatCap → workspace sync. MatCap is an external advisor that runs warm intros
 * to investors on the founder's behalf and tracks each intro's progress. This
 * pulls the advisor pipeline and folds it into the CRM:
 *
 *   - overlap (a MatCap intro matches an existing investor) → propose the intro
 *     as activity tagged `source: "matcap"` (shown in the investor's Activity
 *     timeline and counted on the connector card) plus an `investors.update`
 *     that nudges status forward (never backward) and copies the advisor's next
 *     action;
 *   - a new prospect (no CRM match) → propose `investors.add` so the advisor's
 *     pipeline enters the CRM. On a later sync it matches and gets its intro
 *     logged.
 *
 * Meeting vs communication: most MatCap touches are NOT meetings — an intro
 * request, an introduction, a self-outreach or a follow-up question is contact
 * activity, not a sit-down. Only `first_meeting_complete` is a real meeting. So
 * the intro is routed by status: a genuine meeting → `meeting.create` (meetings
 * table), everything else → `email.log` (the communications lane, which exists
 * for "activity but not meetings"). This keeps the Activity timeline honest
 * about what actually happened.
 *
 * Pull-only: nothing is ever written back to MatCap. Nothing touches the DB or
 * disk here either — every change is a pending proposal the founder approves.
 *
 * Dedupe: intro ids already logged in EITHER lane (a `meeting.create` /
 * `email.log` proposal or row, any status) are skipped; new prospects already
 * proposed as `investors.add` (any status) are skipped — so re-running is cheap
 * and a rejected proposal never re-proposes.
 */

export type MatcapSyncOptions = { sinceDays?: number; dryRun?: boolean };

/** MatCap status → canonical CRM status. */
const STATUS_MAP: Record<string, Status> = {
  // matcap_intro lifecycle
  intro_request_sent: "Outreach sent",
  introduced: "Replied",
  // self-record lifecycle
  self_outreach: "Outreach sent",
  first_meeting_complete: "Met",
  follow_up_questions: "Diligence",
  invested: "Committed",
  // shared terminal
  passed: "Passed",
};

/** Human label for a raw MatCap status, for note/summary copy. */
const STATUS_LABEL: Record<string, string> = {
  intro_request_sent: "Intro requested",
  introduced: "Introduced",
  passed: "Passed",
  self_outreach: "Self outreach",
  first_meeting_complete: "First meeting",
  follow_up_questions: "Follow-up questions",
  invested: "Invested",
};

/**
 * Whether a MatCap status represents an actual meeting or just a contact touch.
 * Only a completed first meeting is a meeting; an intro request, an introduction,
 * a self-outreach or async follow-up questions are communication, not a sit-down.
 * Unknown statuses default to communication — a meeting is the stronger claim and
 * shouldn't be assumed from a status we don't recognise.
 */
const MEETING_STATUSES: ReadonlySet<string> = new Set(["first_meeting_complete"]);

type MatcapActivityKind = "meeting" | "communication";

function activityKind(status: string): MatcapActivityKind {
  return MEETING_STATUSES.has(status) ? "meeting" : "communication";
}

/** Funnel order for the progressive statuses (parked/terminal excluded → -1). */
const PROGRESSION: readonly string[] = STATUSES.filter(
  (s) => s !== "Passed" && s !== "On hold",
);

function progressRank(status: string): number {
  return PROGRESSION.indexOf(status);
}

/**
 * The status to move an investor to given MatCap's view — or null to leave it.
 * Only ever advances down the funnel; records a pass or an investment as a
 * terminal outcome; never reopens a parked (Passed/On hold) or closed-won
 * (Committed) row from a progressive signal.
 */
function nextStatus(current: string, mapped: Status | undefined): Status | null {
  if (!mapped || mapped === current) return null;
  if (current === "Committed") return null; // closed-won — never walk back
  if (mapped === "Committed") return "Committed"; // an investment trumps any prior state
  if (mapped === "Passed") return current === "Passed" ? null : "Passed";
  if (current === "Passed" || current === "On hold") return null; // don't reopen a parked row
  return progressRank(mapped) > progressRank(current) ? mapped : null;
}

function statusLabel(raw: string): string {
  return STATUS_LABEL[raw] ?? raw;
}

/** Numeric tail of a MatCap id ("matcap_intro:1782" → "1782") for a short slug. */
function shortId(id: string): string {
  return (id.split(":").pop() ?? id).slice(-6);
}

function contactLine(rec: MatcapInvestor): string {
  const role = rec.role ? ` (${rec.role})` : "";
  const email = rec.email ? ` <${rec.email}>` : "";
  return `${rec.investorName}${role}${email}`.trim();
}

function introTitle(rec: MatcapInvestor): string {
  return rec.firm ? `MatCap intro: ${rec.investorName}, ${rec.firm}` : `MatCap intro: ${rec.investorName}`;
}

/** Adapt a MatCap record into the shared matcher's meeting shape. */
function toExternalMeeting(rec: MatcapInvestor): ExternalMeeting {
  return {
    source: "matcap",
    externalId: rec.id,
    title: rec.firm ?? rec.investorName,
    startISO: rec.lastTouchAt,
    attendees: [{ name: rec.investorName, email: rec.email }],
    selfEmail: null,
  };
}

export async function syncMatcap(opts: MatcapSyncOptions = {}): Promise<SyncReport> {
  const { sinceDays = 14, dryRun = false } = opts;
  const cutoff = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();

  let scannedTotal = 0;

  const loggedIntros = knownExternalIds("matcap");
  const proposedAdds = knownInvestorAddExternalIds();

  // Investor rows feed the add-path's byId lookup + fuzzy duplicate check. Built
  // lazily, once, the first time `dispose` needs them — only after the runner's
  // empty-candidate early return, matching the original ordering.
  let investorState: { byId: Map<number, Investor>; nameCandidates: { id: number; name: string }[] } | null = null;
  const investorRows = () => {
    if (!investorState) {
      const rows = db.select().from(investors).all();
      investorState = {
        byId: new Map(rows.map((r) => [r.id, r])),
        // Candidate names for the fuzzy duplicate flag on the add path.
        nameCandidates: rows.map((r) => ({ id: r.id, name: r.name })),
      };
    }
    return investorState;
  };

  return runSync<MatcapInvestor>({
    source: "matcap",
    dryRun,
    fetchItems: async () => {
      const all = await listMatcapInvestors();
      scannedTotal = all.length;
      // Bound to recent activity (lastTouchAt is the most recent touch); keep
      // records with no timestamp since we can't date them.
      return all.filter((r) => !r.lastTouchAt || r.lastTouchAt >= cutoff);
    },
    scannedCount: () => scannedTotal,
    toContext: (rec) => ({
      externalId: rec.id,
      title: introTitle(rec),
      date: (rec.lastTouchAt ?? new Date().toISOString()).slice(0, 10),
      external: toExternalMeeting(rec),
      data: undefined,
    }),
    dispose: (ctx, match) => {
      const rec = ctx.item;
      if (match) {
        if (loggedIntros.has(rec.id)) return { type: "skip" };
        return {
          type: "propose",
          item: { externalId: ctx.externalId, title: ctx.title, date: ctx.date, match },
          createProposal: () =>
            proposeIntro(rec, match, ctx.date, investorRows().byId.get(match.investorId)),
        };
      }
      if (proposedAdds.has(rec.id)) return { type: "skip" };
      // The matcher found no ≥0.7 contact match, so run the fuzzy name check —
      // a near-name hit here is a genuine duplicate suspect to flag for review.
      const dup = findPossibleDuplicate(rec.firm || rec.investorName, investorRows().nameCandidates);
      return {
        type: "propose",
        item: {
          externalId: ctx.externalId,
          title: ctx.title,
          date: ctx.date,
          match: newProspectMatch(rec, dup),
        },
        createProposal: () => proposeNewInvestor(rec, ctx.date, dup),
      };
    },
  });
}

/** A sentinel "match" for a brand-new prospect we'll add (no existing investor). */
function newProspectMatch(rec: MatcapInvestor, dup: PossibleDuplicate | null): MatchResult {
  const reasons = ["new MatCap prospect — adds to the pipeline"];
  if (dup) {
    reasons.push(
      `⚠ possible duplicate of ${dup.investorName} (#${dup.investorId}, ${Math.round(dup.similarity * 100)}%)`,
    );
  }
  return {
    investorId: 0,
    investorName: rec.firm || rec.investorName,
    score: 0,
    confidence: "medium",
    reasons,
  };
}

/**
 * The on-disk note for one MatCap intro — markdown body + its workspace path.
 * Shared by the meeting and communication payloads so both lanes write the same
 * progress note. `displayName` is the investor/firm name used in the note + path.
 */
function introNote(
  rec: MatcapInvestor,
  date: string,
  displayName: string,
  investorId?: number,
): { filePath: string; noteContent: string } {
  const label = statusLabel(rec.status);
  const filePath = `progress/${date}-${slugify(displayName)}-${shortId(rec.id)}.md`;

  const noteLines = [
    "---",
    "source: matcap",
    `externalId: ${rec.id}`,
    `investor: ${displayName}${investorId != null ? ` (#${investorId})` : ""}`,
    `contact: ${contactLine(rec)}`,
    `advisor: ${rec.nodeName ?? "MatCap"}`,
    `status: ${label}`,
    `date: ${date}`,
    "---",
    "",
    `# ${introTitle(rec)}`,
    "",
    `Warm intro run by ${rec.nodeName ?? "MatCap"} (advisor). Current status: **${label}**.`,
  ];
  if (rec.notes?.trim()) noteLines.push("", rec.notes.trim());

  return { filePath, noteContent: `${noteLines.join("\n")}\n` };
}

/**
 * Build the `meeting.create` payload for a MatCap intro that IS a real meeting
 * (status `first_meeting_complete`). `investorId` is the matched CRM investor
 * when we have one; for a brand-new prospect it's omitted here and filled in at
 * apply time (once the `investors.add` creates the row), so a new prospect's
 * intro is logged the moment it's added — not on a later sync.
 */
function buildIntroMeeting(
  rec: MatcapInvestor,
  date: string,
  displayName: string,
  investorId?: number,
): Record<string, unknown> {
  const label = statusLabel(rec.status);
  const { filePath, noteContent } = introNote(rec, date, displayName, investorId);

  return {
    ...(investorId != null ? { investorId } : {}),
    date,
    title: introTitle(rec),
    attendees: contactLine(rec),
    stage: label,
    summary: `Warm intro via MatCap (${rec.nodeName ?? "advisor"}) — ${label}.`,
    filePath,
    source: "matcap",
    externalId: rec.id,
    noteContent,
  };
}

/**
 * Build the `email.log` payload for a MatCap intro that is contact activity, not
 * a meeting (intro request / introduction / self-outreach / follow-up). It lands
 * in the communications lane. `direction` is left null — it's an advisor touch,
 * not a directional email, and a null direction still advances `lastContactAt`
 * at apply time (the same staleness bump a logged meeting gives). `investorId`
 * is filled in at apply time for a brand-new prospect, like the meeting path.
 */
function buildIntroCommunication(
  rec: MatcapInvestor,
  date: string,
  displayName: string,
  investorId?: number,
): Record<string, unknown> {
  const label = statusLabel(rec.status);
  const { filePath, noteContent } = introNote(rec, date, displayName, investorId);

  return {
    ...(investorId != null ? { investorId } : {}),
    direction: null,
    subject: introTitle(rec),
    snippet: `Warm intro via MatCap (${rec.nodeName ?? "advisor"}) — ${label}.`,
    date,
    filePath,
    source: "matcap",
    externalId: rec.id,
    noteContent,
  };
}

/** Propose the intro (as a meeting or a communication, by status) + a status move. */
function proposeIntro(
  rec: MatcapInvestor,
  match: MatchResult,
  date: string,
  current: Investor | undefined,
): number {
  const label = statusLabel(rec.status);

  let introId: number;
  if (activityKind(rec.status) === "meeting") {
    const meeting = buildIntroMeeting(rec, date, match.investorName, match.investorId);
    introId = createProposal({
      kind: "meeting.create",
      summary:
        `MatCap: meeting with ${match.investorName} (${label}, ${date}) — ` +
        `matched by ${match.reasons.join("; ")} (${match.confidence})`,
      payload: { meeting },
      filesChanged: [meeting.filePath as string],
    });
  } else {
    const email = buildIntroCommunication(rec, date, match.investorName, match.investorId);
    introId = createProposal({
      kind: "email.log",
      summary:
        `MatCap: intro to ${match.investorName} (${label}, ${date}) — ` +
        `matched by ${match.reasons.join("; ")} (${match.confidence})`,
      payload: { email },
      filesChanged: [email.filePath as string],
    });
  }

  // Status / next-action move, only when it advances the funnel.
  const patch: Record<string, string> = {};
  const next = nextStatus(current?.status ?? "Not started", STATUS_MAP[rec.status]);
  if (next) patch.status = next;
  if (rec.nextActionText?.trim()) patch.nextAction = rec.nextActionText.trim();
  if (rec.nextActionDate?.trim()) patch.nextActionDueAt = rec.nextActionDate.trim();
  if (Object.keys(patch).length > 0) {
    createProposal({
      kind: "investors.update",
      summary:
        `MatCap: ${match.investorName}` +
        (patch.status ? ` → ${patch.status}` : " next action") +
        " (advisor pipeline)",
      payload: { id: match.investorId, patch },
    });
  }

  return introId;
}

/** Propose adding a brand-new prospect from the advisor pipeline. */
function proposeNewInvestor(rec: MatcapInvestor, date: string, dup: PossibleDuplicate | null): number {
  const status = STATUS_MAP[rec.status] ?? "Outreach sent";
  const notes = [rec.notes?.trim(), `Added from the MatCap advisor pipeline (intro by ${rec.nodeName ?? "MatCap"}).`]
    .filter(Boolean)
    .join("\n\n");

  // The intro itself — logged AT APPLY TIME, once the add creates the investor row
  // (createMeeting/createEmailLog fills in the new id). This is why a brand-new
  // prospect is counted as an intro immediately, not only after a later sync
  // matches it. Routed by status into the meeting or communication lane, like the
  // matched-investor path: only a completed first meeting is a meeting.
  const displayName = rec.firm || rec.investorName;
  const isMeeting = activityKind(rec.status) === "meeting";
  const introMeeting = isMeeting ? buildIntroMeeting(rec, date, displayName) : undefined;
  const introCommunication = isMeeting ? undefined : buildIntroCommunication(rec, date, displayName);
  const introFilePath = (introMeeting ?? introCommunication)!.filePath as string;

  return createProposal({
    kind: "investors.add",
    summary:
      `MatCap: add ${rec.firm || rec.investorName} (new advisor prospect, ${statusLabel(rec.status)})` +
      (dup ? ` — possible duplicate of ${dup.investorName}` : ""),
    payload: {
      investor: {
        name: rec.firm || rec.investorName,
        contact: contactLine(rec),
        status,
        hq: rec.geography || undefined,
        checkSize: rec.checkSize || undefined,
        nextAction: rec.nextActionText?.trim() || undefined,
        nextActionDueAt: rec.nextActionDate?.trim() || undefined,
        lastContactAt: date,
        notes: notes || undefined,
      },
      // Read by knownInvestorAddExternalIds for dedupe; ignored at apply time.
      matcapId: rec.id,
      // Logged as the source=matcap intro at apply time (see addInvestor) — into
      // the meeting lane or the communication lane, whichever the status implies.
      introMeeting,
      introCommunication,
      // Surfaced as a warning chip on the approval card (buildProposalView);
      // ignored at apply time. Only set when a near-name existing investor exists.
      possibleDuplicate: dup ?? undefined,
    },
    filesChanged: [introFilePath],
  });
}
