import { desc, sql } from "drizzle-orm";

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { TasksBoard } from "@/components/crm/tasks/tasks-board";
import type { TaskProposal } from "@/components/crm/tasks/proposed-lane";
import type { TaskTicket } from "@/components/crm/tasks/types";
import { db } from "@/db";
import { investors, meetings, scenarios, tasks } from "@/db/schema";
import { listPendingProposals, payloadInvestorId, payloadTaskId } from "@/lib/agent/proposals";
import { dueLabel, parseDbDate, taskBucket } from "@/lib/crm/dates";
import { FALLBACK_STATUS_STYLE, STATUS_STYLES } from "@/lib/crm/stages";
import { impactLabel, taskImpactScore } from "@/lib/crm/task-impact";
import { buildTaskSuggestions } from "@/lib/crm/task-suggestions";
import { activeScenario, liveRaise } from "@/lib/round/raise";

export const dynamic = "force-dynamic";

// How many of the most-recently-completed tasks to keep in the (collapsed) Done
// section — enough to undo a misclick without unbounded history.
const DONE_LIMIT = 25;

export default async function TasksPage() {
  const now = new Date();

  // Canceled tasks are archived — never shown in lanes (recoverable via undo).
  const openRows = await db
    .select()
    .from(tasks)
    .where(sql`${tasks.status} = 'open'`)
    .all();
  const doneRows = await db
    .select()
    .from(tasks)
    .where(sql`${tasks.status} = 'done'`)
    .orderBy(desc(tasks.doneAt))
    .limit(DONE_LIMIT)
    .all();
  const investorRows = await db.select().from(investors).all();
  const meetingRows = await db.select().from(meetings).all();
  const scenarioRows = await db.select().from(scenarios).all();

  const live = liveRaise(activeScenario(scenarioRows));
  const activeRoundName = live.round?.name ?? null;
  const raise = {
    roundName: activeRoundName,
    gap: Math.max(0, live.fill.target - live.fill.secured),
    secured: live.fill.secured,
    securedCount: live.securedCount,
    inDiligence: investorRows.filter(
      (r) => r.status === "Diligence" || r.status === "Term sheet",
    ).length,
  };

  const investorById = new Map(
    investorRows.map((r) => [
      r.id,
      {
        name: r.name,
        logoSrc: resolveLogoSrc(r.logo),
        status: r.status,
        committedAmount: r.committedAmount,
        checkSize: r.checkSize,
      },
    ]),
  );

  const meetingById = new Map(
    meetingRows.map((m) => {
      const when = parseDbDate(m.date);
      const dateLabel = when
        ? when.toLocaleDateString(undefined, { month: "short", day: "numeric" })
        : null;
      const label = [dateLabel, m.title ?? "meeting", m.source !== "manual" ? `· ${m.source}` : null]
        .filter(Boolean)
        .join(" ");
      return [m.id, { id: m.id, label }];
    }),
  );

  const toTicket = (t: (typeof openRows)[number]): TaskTicket => {
    const inv = t.investorId != null ? investorById.get(t.investorId) : undefined;
    const impactInput = {
      investorStatus: inv?.status ?? null,
      committedAmount: inv?.committedAmount ?? null,
      checkSize: inv?.checkSize ?? null,
    };
    return {
      id: t.id,
      text: t.text,
      notes: t.notes ?? null,
      bucket: taskBucket(t.dueAt, now),
      dueAt: t.dueAt ?? null,
      dueLabel: dueLabel(t.dueAt, now),
      status: t.status,
      pinned: t.pinned,
      investorId: t.investorId ?? null,
      investorName: inv?.name ?? null,
      logoSrc: inv?.logoSrc ?? null,
      stageLabel: inv?.status ?? null,
      stageStyle: inv ? (STATUS_STYLES[inv.status] ?? FALLBACK_STATUS_STYLE) : null,
      impactLabel: impactLabel(impactInput),
      impactScore: taskImpactScore(impactInput),
      meeting: t.meetingId != null ? (meetingById.get(t.meetingId) ?? null) : null,
      createdAt: t.createdAt ?? null,
    };
  };

  // Within-lane order: pinned first, then raise impact, then soonest due, then id.
  // The board groups by urgency lane and preserves this input order inside each.
  const dueTime = (d: string | null) => parseDbDate(d)?.getTime() ?? Number.POSITIVE_INFINITY;
  const open = openRows.map(toTicket).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (b.impactScore !== a.impactScore) return b.impactScore - a.impactScore;
    const dt = dueTime(a.dueAt) - dueTime(b.dueAt);
    if (dt !== 0) return dt;
    return a.id - b.id;
  });
  const done = doneRows.map(toTicket);

  // Raw rows by id, so a `tasks.*` proposal can be diffed against the live task
  // for the detail sheet's one-glance old→new line.
  const taskRowById = new Map([...openRows, ...doneRows].map((t) => [t.id, t]));

  // Build the "old → new" diff for a task proposal, in the founder's voice.
  // due dates render through the shared `dueLabel`; status moves read literally.
  const taskProposalDiff = (kind: string, payload: Record<string, unknown>): string | null => {
    const id = payloadTaskId(kind, payload);
    const row = id != null ? taskRowById.get(id) : undefined;
    if (kind === "tasks.done") return "open → done";
    if (kind === "tasks.cancel") return "open → canceled";
    if (kind === "tasks.update") {
      const patch = (payload.patch as Record<string, unknown>) ?? {};
      if ("dueAt" in patch) {
        const before = dueLabel(row?.dueAt ?? null, now) ?? "no date";
        const after = dueLabel((patch.dueAt as string | null) ?? null, now) ?? "no date";
        return `due ${before} → ${after}`;
      }
      if (typeof patch.text === "string") {
        return `“${row?.text ?? "…"}” → “${patch.text}”`;
      }
    }
    return null;
  };

  const suggestions = buildTaskSuggestions(now, investorRows, meetingRows);

  // Pending `tasks.*` proposals from the propose→approve→apply→log loop — the
  // agent-native inbox the board surfaces above the founder's own suggestions.
  // Payload is stored as JSON text, so parse defensively and skip malformed rows.
  const proposals: TaskProposal[] = listPendingProposals()
    .filter((p) => p.kind.startsWith("tasks."))
    .map((p): TaskProposal | null => {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(p.payload) as Record<string, unknown>;
      } catch {
        return null;
      }
      const investorId = payloadInvestorId(p.kind, payload);
      const inv = investorId != null ? investorById.get(investorId) : undefined;
      return {
        id: p.id,
        kind: p.kind,
        summary: p.summary,
        investorName: inv?.name ?? null,
        impactLabel: inv
          ? impactLabel({
              investorStatus: inv.status,
              committedAmount: inv.committedAmount,
              checkSize: inv.checkSize,
            })
          : null,
        taskId: payloadTaskId(p.kind, payload),
        diff: taskProposalDiff(p.kind, payload),
      };
    })
    .filter((p): p is TaskProposal => p !== null);

  return (
    <TasksBoard
      open={open}
      done={done}
      suggestions={suggestions}
      proposals={proposals}
      activeRoundName={activeRoundName}
      raise={raise}
      investors={investorRows.map((r) => ({
        id: r.id,
        name: r.name,
        logoSrc: resolveLogoSrc(r.logo),
      }))}
    />
  );
}
