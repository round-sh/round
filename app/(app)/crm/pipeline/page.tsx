import Link from "next/link";
import { asc, sql } from "drizzle-orm";

import { CommandCenter } from "@/components/crm/pipeline/command-center";
import { PipelineClient } from "@/components/crm/pipeline/pipeline-client";
import type { GhostProposal, PendingKindHint, PipelineCard } from "@/components/crm/pipeline/types";
import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { db } from "@/db";
import { investors, roundSources, scenarios, tasks } from "@/db/schema";
import { listPendingProposals, payloadInvestorId } from "@/lib/agent/proposals";
import { parseDbDate } from "@/lib/crm/dates";
import { getStageGroups } from "@/lib/crm/pipeline-stages";
import { COMMITTED_STATUS, ENGAGED_STATUSES } from "@/lib/crm/status";
import { activeScenario, liveRaise } from "@/lib/round/raise";
import { readWorkspaceSettings } from "@/lib/workspace/settings";

export const dynamic = "force-dynamic";

function whenLabel(createdAt: string): string {
  const d = parseDbDate(createdAt);
  if (!d) return createdAt;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Per-investor attention flags, computed against the wall clock at request time. */
function attentionFlags(
  r: { status: string; lastContactAt: string | null; nextActionDueAt: string | null; id: number },
  staleDays: number,
  overdueTaskInvestors: Set<number>,
): { isStale: boolean; isOverdue: boolean } {
  const now = Date.now();
  const staleMs = staleDays * 24 * 60 * 60 * 1000;
  const lastContact = parseDbDate(r.lastContactAt);
  const nextDue = parseDbDate(r.nextActionDueAt);
  const engaged = ENGAGED_STATUSES.has(r.status) && r.status !== COMMITTED_STATUS;
  const closed = r.status === COMMITTED_STATUS || r.status === "Passed";
  return {
    isStale: engaged && lastContact !== null && now - lastContact.getTime() > staleMs,
    isOverdue:
      !closed && ((nextDue !== null && nextDue.getTime() < now) || overdueTaskInvestors.has(r.id)),
  };
}

/** Map a non-status proposal kind to the provenance the board surfaces. */
function provenanceFor(kind: string): PendingKindHint | null {
  if (kind === "meeting.create") return "meeting";
  if (kind === "investors.update") return "enrichment";
  if (kind === "outreach.draft") return "draft";
  if (kind === "tasks.add" || kind === "tasks.update") return "task";
  return null;
}

/** Investor ids with an open task already past due. */
function overdueTaskInvestorIds(openTasks: Array<{ dueAt: string | null; investorId: number | null }>): Set<number> {
  const now = Date.now();
  return new Set(
    openTasks
      .filter((t) => {
        const due = parseDbDate(t.dueAt);
        return due !== null && due.getTime() < now;
      })
      .map((t) => t.investorId)
      .filter((id): id is number => id != null),
  );
}


export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; attention?: string }>;
}) {
  const { view, attention } = await searchParams;
  const settings = readWorkspaceSettings();
  const groups = getStageGroups();

  const rows = await db
    .select()
    .from(investors)
    .orderBy(sql`${investors.rank} IS NULL`, asc(investors.rank), asc(investors.name))
    .all();
  const sources = await db.select().from(roundSources).orderBy(asc(roundSources.sortOrder)).all();
  const scenarioRows = await db.select().from(scenarios).orderBy(asc(scenarios.id)).all();
  const openTasks = await db.select().from(tasks).where(sql`${tasks.status} = 'open'`).all();
  const pending = listPendingProposals();

  // ── Agent proposals: status moves become ghost cards; the rest badge the card.
  const ghosts: GhostProposal[] = [];
  const pendingCountByInvestor = new Map<number, number>();
  // Track which provenance kinds are pending per investor; if exactly one kind
  // is waiting we can label the Bot badge with it ("Meeting synced — review").
  const pendingKindsByInvestor = new Map<number, Set<PendingKindHint>>();
  for (const p of pending) {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(p.payload) as Record<string, unknown>;
    } catch {
      continue;
    }
    const investorId = payloadInvestorId(p.kind, payload);
    if (investorId == null) continue;
    const inv = rows.find((r) => r.id === investorId);
    if (!inv) continue;

    const proposedStatus =
      p.kind === "investors.update"
        ? ((payload.patch as Record<string, unknown>)?.status as string | undefined)
        : undefined;
    if (proposedStatus && proposedStatus !== inv.status) {
      const proposedAt = parseDbDate(p.createdAt);
      const updatedAt = parseDbDate(inv.updatedAt);
      ghosts.push({
        proposalId: p.id,
        investorId,
        investorName: inv.name,
        summary: p.summary,
        proposedStatus,
        createdAtLabel: whenLabel(p.createdAt),
        drift: Boolean(proposedAt && updatedAt && updatedAt > proposedAt),
      });
    } else {
      pendingCountByInvestor.set(investorId, (pendingCountByInvestor.get(investorId) ?? 0) + 1);
      const hint = provenanceFor(p.kind);
      if (hint) {
        const set = pendingKindsByInvestor.get(investorId) ?? new Set<PendingKindHint>();
        set.add(hint);
        pendingKindsByInvestor.set(investorId, set);
      }
    }
  }

  // ── Card DTOs with server-computed attention flags.
  const overdueTaskInvestors = overdueTaskInvestorIds(openTasks);
  const cards: PipelineCard[] = rows.map((r) => {
    // "Engaged with no next step" is a single server-side truth (same place as
    // isStale/isOverdue) so the rail and card badge can't drift from the funnel.
    const engaged = ENGAGED_STATUSES.has(r.status) && r.status !== COMMITTED_STATUS;
    const noNextStep = engaged && !r.nextAction;
    const kinds = pendingKindsByInvestor.get(r.id);
    const pendingKindHint = kinds && kinds.size === 1 ? [...kinds][0] : null;
    return {
      id: r.id,
      name: r.name,
      rank: r.rank,
      updatedAt: r.updatedAt,
      tier: r.tier,
      type: r.type,
      contact: r.contact,
      fit: r.fit,
      checkSize: r.checkSize,
      status: r.status,
      nextAction: r.nextAction,
      committedAmount: r.committedAmount,
      logoSrc: resolveLogoSrc(r.logo),
      ...attentionFlags(r, settings.staleDays, overdueTaskInvestors),
      noNextStep,
      pendingProposalCount: pendingCountByInvestor.get(r.id) ?? 0,
      pendingKindHint,
    };
  });

  // ── Command-center aggregates — the same live-raise read as /overview:
  // committed capital is the active scenario's committed + paid checks; the
  // legacy source buckets only stand in when no scenario carries a raise.
  const raise = liveRaise(activeScenario(scenarioRows));
  const targetTotal = raise.round
    ? raise.fill.target
    : sources.reduce((sum, s) => sum + s.targetAmount, 0);
  const committedTotal = raise.round
    ? raise.fill.secured
    : sources.reduce((sum, s) => sum + s.committedAmount, 0);
  const engagedCount = rows.filter((r) => ENGAGED_STATUSES.has(r.status)).length;
  const attentionCount = cards.filter((c) => c.isStale || c.isOverdue).length;

  if (cards.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card/40 p-10 text-center">
        <p className="text-sm text-foreground">No pipeline yet.</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Add investors in{" "}
          <Link href="/crm/investors" className="text-primary underline-offset-2 hover:underline">
            the CRM
          </Link>{" "}
          — or ask your agent to source a target list — and they&apos;ll flow through the funnel
          here.
        </p>
      </div>
    );
  }

  return (
    <>
      <CommandCenter
        committedTotal={committedTotal}
        targetTotal={targetTotal}
        roundName={raise.round?.name ?? null}
        engaged={engagedCount}
        total={cards.length}
        attention={attentionCount}
        pendingProposals={pending.length}
      />

      <PipelineClient
        cards={cards}
        groups={groups}
        ghosts={ghosts}
        sources={sources.map((s) => ({ id: s.id, label: s.label }))}
        initialView={view === "list" ? "list" : "board"}
        initialAttention={attention === "1"}
      />
    </>
  );
}
