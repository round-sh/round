/**
 * Deterministic "who is owed an email" signals for the Outreach worklist — the
 * exact same idea as lib/crm/task-suggestions.ts, but scoped to outreach moves
 * the founder can delegate to the agent with one click. No LLM call: every row
 * is inferred from data the founder already has (meetings with no draft,
 * advanced-stage investors gone quiet, fresh-but-uncontacted warm paths), so the
 * page opens with a truthful list rather than an empty placeholder.
 *
 * Server-only (queries the DB for pending proposals). Each signal carries a
 * stable `key` for per-session dismissal and an `ask` (via agentAskForStatus)
 * that drives the one-click `outreach.draft` proposal. A signal drops out the
 * moment its condition is covered — a pending outreach proposal OR a fresh draft
 * for that investor — so the lane never re-asks for work already in flight.
 */

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { type Investor, type Meeting, type OutreachDraft } from "@/db/schema";
import { parseDbDate } from "@/lib/crm/dates";
import { STALE_DAYS } from "@/lib/crm/signals";
import { agentAskForStatus, type AgentAsk } from "@/lib/crm/stages";
import { impactLabel, taskImpactScore } from "@/lib/crm/task-impact";

export type OutreachSignalKind = "intro" | "follow-up" | "reengage" | "update-due";

export type OutreachSignal = {
  key: string;
  kind: OutreachSignalKind;
  investorId: number;
  investorName: string;
  logoSrc: string | null;
  status: string;
  label: string; // what to do, founder-facing
  reason: string; // why it surfaced (the signal)
  impactLabel: string | null; // "$2M · Term sheet"
  score: number;
  ask: AgentAsk; // the agent delegation (intro | follow-up | diligence-prep)
  // People at this org, primary first — the recipient picker on the owed row.
  // Attached by the page after the pure build (it owns the contacts read).
  recipients?: { id: number; name: string; role: string | null; primary: boolean }[];
};

const MAX_SIGNALS = 6;
// Done deals and dead leads don't get outreach nudges.
const PARKED = new Set(["Passed", "On hold", "Committed"]);
// Don't resurface ancient meetings — only recent calls still want a follow-up.
const MEETING_LOOKBACK_DAYS = 45;
// A draft this fresh already covers the ask — don't re-suggest the same email.
const DRAFT_FRESH_DAYS = 7;

function daysBetween(a: Date, b: Date): number {
  return Math.floor((a.getTime() - b.getTime()) / 86_400_000);
}

/**
 * Build the ranked owed-outreach list (capped). Investors / meetings / drafts /
 * the in-flight `outreach.draft` investor ids are all passed in — the page
 * already read the pending-proposals table for its review queue, so this is a
 * pure function with no DB access of its own.
 */
export function buildOutreachSignals(
  now: Date,
  investorRows: Investor[],
  meetingRows: Meeting[],
  draftRows: OutreachDraft[],
  /** Investors with a pending outreach.draft proposal — that ask is already queued. */
  proposedInvestorIds: Set<number>,
): OutreachSignal[] {
  const invById = new Map(investorRows.map((r) => [r.id, r]));

  // Investors with a fresh saved draft (any status) — the email already exists,
  // so the founder owes a review/send, not a new draft.
  const freshDraftInvestorIds = new Set<number>();
  for (const d of draftRows) {
    if (d.investorId == null) continue;
    const created = parseDbDate(d.createdAt);
    if (created && daysBetween(now, created) <= DRAFT_FRESH_DAYS) {
      freshDraftInvestorIds.add(d.investorId);
    }
  }

  // An investor is "covered" once an ask is in flight or a fresh draft exists.
  const covered = (id: number) => proposedInvestorIds.has(id) || freshDraftInvestorIds.has(id);

  const scoreFor = (inv: Investor) =>
    taskImpactScore({
      investorStatus: inv.status,
      committedAmount: inv.committedAmount,
      checkSize: inv.checkSize,
    });
  const labelFor = (inv: Investor) =>
    impactLabel({
      investorStatus: inv.status,
      committedAmount: inv.committedAmount,
      checkSize: inv.checkSize,
    });

  const out: OutreachSignal[] = [];
  const seen = new Set<number>(); // one signal per investor (the strongest)

  const push = (signal: OutreachSignal) => {
    if (seen.has(signal.investorId)) return;
    seen.add(signal.investorId);
    out.push(signal);
  };

  // 1. Meetings with no draft → follow-up. The strongest signal: a real
  //    conversation happened and no email has gone out since.
  for (const m of meetingRows) {
    if (m.investorId == null || covered(m.investorId)) continue;
    const inv = invById.get(m.investorId);
    if (!inv || PARKED.has(inv.status)) continue;
    const when = parseDbDate(m.date);
    if (!when) continue;
    const age = daysBetween(now, when);
    if (age < 0 || age > MEETING_LOOKBACK_DAYS) continue; // future or too old
    const dateLabel = when.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    push({
      key: `meeting:${m.id}`,
      kind: "follow-up",
      investorId: inv.id,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      status: inv.status,
      label: `Follow up after the ${dateLabel} ${inv.name} call`,
      reason: `Met ${age === 0 ? "today" : `${age}d ago`} · no email since`,
      impactLabel: labelFor(inv),
      score: scoreFor(inv) + 5,
      ask: "follow-up",
    });
  }

  // 2. Advanced-stage investors gone quiet → reengage. Dollars are close and the
  //    line has gone cold.
  for (const inv of investorRows) {
    if (covered(inv.id)) continue;
    if (inv.status !== "Diligence" && inv.status !== "Term sheet") continue;
    const last = parseDbDate(inv.lastContactAt);
    if (!last) continue;
    const quiet = daysBetween(now, last);
    if (quiet < STALE_DAYS) continue;
    push({
      key: `reengage:${inv.id}:${inv.lastContactAt}`,
      kind: "reengage",
      investorId: inv.id,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      status: inv.status,
      label: `Re-engage ${inv.name} — ${quiet}d quiet in ${inv.status}`,
      reason: `${quiet} days quiet`,
      impactLabel: labelFor(inv),
      score: scoreFor(inv) + Math.min(10, quiet / 3),
      ask: agentAskForStatus(inv.status).ask, // Diligence → diligence-prep
    });
  }

  // 3. Sourced / warm-path investors with no intro yet → intro. The top of the
  //    funnel: a fresh investor the founder hasn't reached out to.
  for (const inv of investorRows) {
    if (covered(inv.id)) continue;
    if (inv.status !== "Not started" && inv.status !== "Warm path building") continue;
    const { ask } = agentAskForStatus(inv.status); // → "intro"
    push({
      key: `intro:${inv.id}`,
      kind: "intro",
      investorId: inv.id,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      status: inv.status,
      label:
        inv.status === "Warm path building"
          ? `Draft the warm intro to ${inv.name}`
          : `Open the conversation with ${inv.name}`,
      reason: inv.status === "Warm path building" ? "Warm path, no intro yet" : "Not contacted",
      impactLabel: labelFor(inv),
      score: scoreFor(inv),
      ask,
    });
  }

  return out.sort((a, b) => b.score - a.score).slice(0, MAX_SIGNALS);
}
