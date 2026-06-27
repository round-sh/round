/**
 * Proactive task suggestions — follow-ups the system can already infer from data
 * the founder has, with no new agent run. This is the signature interconnected
 * moment on the Tasks board: meetings that never got a follow-up, objections
 * with no queued response, and advanced-stage investors going quiet.
 *
 * Server-only (queries the DB). Each suggestion carries a stable `key` so the
 * client can dismiss it for the session, and the exact task it would create on
 * "Add" — which resolves the underlying condition so the suggestion then drops
 * off naturally.
 */

import { desc } from "drizzle-orm";

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { db } from "@/db";
import { objections, tasks, type Investor, type Meeting } from "@/db/schema";
import { localIso, parseDbDate } from "@/lib/crm/dates";
import { STALE_DAYS } from "@/lib/crm/signals";
import { taskImpactScore, impactLabel } from "@/lib/crm/task-impact";

export type TaskSuggestion = {
  key: string;
  kind: "meeting-followup" | "objection-response" | "stale-investor";
  label: string;
  investorId: number;
  meetingId: number | null;
  investorName: string;
  logoSrc: string | null;
  impactLabel: string | null;
  score: number;
  taskText: string;
  dueAt: string | null;
};

const MAX_SUGGESTIONS = 5;
// Active = worth chasing. Done deals and dead leads don't generate follow-ups.
const PARKED = new Set(["Passed", "On hold", "Committed"]);
// STALE_DAYS (an advanced-stage investor this quiet is drifting) is owned by
// lib/crm/signals.ts now — the list, rail, and this engine share one threshold.
// Don't resurface ancient meetings — only recent calls still want a follow-up.
const MEETING_LOOKBACK_DAYS = 45;

function daysBetween(a: Date, b: Date): number {
  return Math.floor((a.getTime() - b.getTime()) / 86_400_000);
}

/**
 * Build the ranked suggestion list (capped). Investors + meetings are passed in
 * (the page already loaded them) so we only hit the DB for the tables it didn't:
 * tasks (once) and objections.
 *
 * `limit` caps the returned rows (default MAX_SUGGESTIONS for the Tasks board).
 * Callers that apply their own grouping — e.g. the overview rail dedupes to one
 * row per investor — pass a larger limit so the cap runs after their reshape.
 */
export function buildTaskSuggestions(
  now: Date,
  investorRows: Investor[],
  meetingRows: Meeting[],
  limit: number = MAX_SUGGESTIONS,
): TaskSuggestion[] {
  const invById = new Map(investorRows.map((r) => [r.id, r]));

  // One read of the tasks table; derive every view from it.
  const allTasks = db.select().from(tasks).all();
  const coveredMeetingIds = new Set(
    allTasks
      .filter((t) => t.status !== "canceled" && t.meetingId != null)
      .map((t) => t.meetingId as number),
  );
  // Latest non-canceled task timestamp per investor — a response counts whether
  // it's still open OR already completed (only a canceled task doesn't), so
  // handling an objection and checking it off stops re-suggesting it. Turns the
  // O(objections × tasks) scan into a map lookup.
  const latestTaskMs = new Map<number, number>();
  for (const t of allTasks) {
    if (t.status === "canceled" || t.investorId == null) continue;
    const ms = parseDbDate(t.createdAt)?.getTime() ?? 0;
    if (ms > (latestTaskMs.get(t.investorId) ?? -1)) latestTaskMs.set(t.investorId, ms);
  }

  const objectionRows = db.select().from(objections).orderBy(desc(objections.createdAt)).all();

  const out: TaskSuggestion[] = [];

  const scoreFor = (inv: typeof investorRows[number]) =>
    taskImpactScore({
      investorStatus: inv.status,
      committedAmount: inv.committedAmount,
      checkSize: inv.checkSize,
    });
  const labelFor = (inv: typeof investorRows[number]) =>
    impactLabel({
      investorStatus: inv.status,
      committedAmount: inv.committedAmount,
      checkSize: inv.checkSize,
    });

  // 1. Meetings with no follow-up task — "Follow up on {date} {investor} call".
  for (const m of meetingRows) {
    if (m.investorId == null || coveredMeetingIds.has(m.id)) continue;
    const inv = invById.get(m.investorId);
    if (!inv || PARKED.has(inv.status)) continue;
    const when = parseDbDate(m.date);
    if (!when) continue;
    const age = daysBetween(now, when);
    if (age < 0 || age > MEETING_LOOKBACK_DAYS) continue; // future or too old
    const dateLabel = when.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    out.push({
      key: `meeting:${m.id}`,
      kind: "meeting-followup",
      label: `Follow up on the ${dateLabel} ${inv.name} call`,
      investorId: inv.id,
      meetingId: m.id,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      impactLabel: labelFor(inv),
      score: scoreFor(inv) + 5, // fresh meetings are the strongest signal
      taskText: `Follow up on the ${dateLabel} ${inv.name} call`,
      dueAt: localIso(now),
    });
  }

  // 2. Objections with no queued response — open task for that investor created
  //    after the objection would count as the response.
  for (const o of objectionRows) {
    if (o.investorId == null) continue;
    const inv = invById.get(o.investorId);
    if (!inv || PARKED.has(inv.status)) continue;
    const raised = parseDbDate(o.createdAt);
    const respondedMs = latestTaskMs.get(o.investorId);
    const hasResponse = raised != null && respondedMs != null && respondedMs >= raised.getTime();
    if (hasResponse) continue;
    const cat = o.category ? `'${o.category}'` : "the";
    out.push({
      key: `objection:${o.id}`,
      kind: "objection-response",
      label: `Respond to ${cat} objection from ${inv.name}`,
      investorId: inv.id,
      meetingId: o.meetingId ?? null,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      impactLabel: labelFor(inv),
      score: scoreFor(inv) + 3,
      taskText: `Respond to ${cat} objection from ${inv.name}`,
      dueAt: localIso(now),
    });
  }

  // 3. Advanced-stage investors gone quiet — "Re-engage {investor} — {n}d quiet".
  for (const inv of investorRows) {
    if (inv.status !== "Diligence" && inv.status !== "Term sheet") continue;
    const last = parseDbDate(inv.lastContactAt);
    if (!last) continue;
    const quiet = daysBetween(now, last);
    if (quiet < STALE_DAYS) continue;
    out.push({
      key: `stale:${inv.id}:${inv.lastContactAt}`,
      kind: "stale-investor",
      label: `Re-engage ${inv.name} — ${quiet} days quiet in ${inv.status}`,
      investorId: inv.id,
      meetingId: null,
      investorName: inv.name,
      logoSrc: resolveLogoSrc(inv.logo),
      impactLabel: labelFor(inv),
      score: scoreFor(inv) + Math.min(10, quiet / 3),
      taskText: `Re-engage ${inv.name}`,
      dueAt: localIso(now),
    });
  }

  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
