import { Suspense } from "react";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { ArrowUpRight } from "lucide-react";

import { SkeletonBand } from "@/components/skeletons";
import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { AgentWaiting, type AgentWaitingRow } from "@/components/round/overview/agent-waiting";
import { NeedsYouToday, type NeedsRow } from "@/components/round/overview/needs-you-today";
import {
  OverviewChecks,
  type OverviewCheck,
} from "@/components/round/overview/overview-checks";
import { RaiseHeadline } from "@/components/round/overview/raise-headline";
import { StatCard } from "@/components/round/stat-card";
import { Badge } from "@/components/ui/badge";
import { db } from "@/db";
import { investors, meetings, roundSources, scenarios } from "@/db/schema";
import { buildProposalView, listPendingProposals } from "@/lib/agent/proposals";
import type { AgeDot } from "@/lib/crm/signals";
import { buildTaskSuggestions, type TaskSuggestion } from "@/lib/crm/task-suggestions";
import { runModel } from "@/lib/round/engine";
import { resolveCrmInvestorId, type CrmInvestorRef } from "@/lib/round/link";
import { activeScenario, liveRaise } from "@/lib/round/raise";
import { teamFloorVerdict } from "@/lib/round/select";
import { CHECK_STATUS, DEFAULT_TEAM_FLOOR } from "@/lib/round/constants";
import { ENGAGED_STATUSES } from "@/lib/crm/status";
import { months, pct, usd, usdCompact } from "@/lib/format";

export const dynamic = "force-dynamic";

function ModelCardLink({
  href,
  label,
  value,
  sub,
  accent,
}: {
  href: string;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <Link href={href} className="group block rounded-xl transition-colors">
      <StatCard
        label={
          <span className="flex items-center gap-1">
            {label}
            <ArrowUpRight className="size-3 opacity-0 transition-opacity group-hover:opacity-60" />
          </span>
        }
        value={value}
        sub={sub}
        accent={accent}
        className="h-full transition-colors group-hover:border-foreground/30"
      />
    </Link>
  );
}

/**
 * The freshness lane that colors a needs-today row's dot, per suggestion kind.
 * A quiet advanced investor reads rose (stale); a meeting/objection awaiting a
 * response reads amber (warming) — the same semantic the CRM uses.
 */
function toneFor(kind: TaskSuggestion["kind"]): AgeDot {
  return kind === "stale-investor" ? "stale" : "warming";
}

/** Sentence-case reason for a needs-today row, compact for the rail. */
function reasonFor(s: TaskSuggestion): string {
  if (s.kind === "stale-investor") return s.label.replace(/^Re-engage .*? — /, "Quiet — ");
  if (s.kind === "meeting-followup") return "Meeting needs a follow-up";
  return "Objection needs a response";
}

// ─── Needs you today (deterministic signals → serializable rows) ─────────────

async function NeedsYouTodayBand() {
  const now = new Date();
  const [investorRows, meetingRows] = await Promise.all([
    db.select().from(investors).all(),
    db.select().from(meetings).all(),
  ]);
  // One row per investor: the home rail nudges *who* needs you today, not every
  // individual meeting/objection (that per-item granularity lives on the Tasks
  // board). Without this, a single busy investor — e.g. two distinct meetings or
  // several open objections — fills multiple identical-looking rows that all open
  // the same investor sheet. Request the full ranked list so the dedupe runs
  // before the cap, then keep the highest-scored signal per investor.
  const seenInvestors = new Set<number>();
  const suggestions = buildTaskSuggestions(
    now,
    investorRows,
    meetingRows,
    Number.POSITIVE_INFINITY,
  )
    .filter((s) => {
      if (seenInvestors.has(s.investorId)) return false;
      seenInvestors.add(s.investorId);
      return true;
    })
    .slice(0, 5);
  const rows: NeedsRow[] = suggestions.map((s) => ({
    key: s.key,
    investorId: s.investorId,
    name: s.investorName,
    logoSrc: s.logoSrc,
    reason: reasonFor(s),
    impactLabel: s.impactLabel,
    tone: toneFor(s.kind),
  }));
  return <NeedsYouToday rows={rows} />;
}

// ─── Agent is waiting on you (pending proposals, capped at 3) ─────────────────

async function AgentWaitingBand() {
  const pending = listPendingProposals();
  const proposals: AgentWaitingRow[] = pending.slice(0, 3).map((row) => {
    const view = buildProposalView(row);
    return { id: view.id, summary: view.summary, impact: view.impact };
  });
  return <AgentWaiting proposals={proposals} pendingCount={pending.length} />;
}

export default async function OverviewPage() {
  const targets = await db.select().from(investors).all();
  const sources = await db.select().from(roundSources).all();
  const scenarioRows = await db.select().from(scenarios).orderBy(asc(scenarios.id)).all();

  const engaged = targets.filter((t) => ENGAGED_STATUSES.has(t.status)).length;

  // Active model = the default scenario (switch/compare lives in the Round section).
  const activeInput = activeScenario(scenarioRows);
  const model = activeInput ? runModel(activeInput) : null;
  const teamFloor = activeInput?.teamFloor ?? DEFAULT_TEAM_FLOOR;
  const teamMeetsFloor = model ? teamFloorVerdict(model, teamFloor).meets : false;

  // The live raise — the same round Setup focuses on, read from the active
  // scenario so check statuses set there (planned → committed → paid) flow
  // through. The raise headline is the scenario's secured money; roundSources
  // stays as the CRM-side bucket breakdown below.
  const raise = liveRaise(activeInput);
  const { round: liveRound, fill, securedCount } = raise;
  const { planned, secured, paid } = fill;
  const checks = raise.checks.slice().sort(
    (a, b) =>
      CHECK_STATUS[a.status ?? "planned"].weight -
        CHECK_STATUS[b.status ?? "planned"].weight || b.amount - a.amount,
  );

  // Resolve each check to its CRM investor (link or name) so the list can render
  // the same clickable chip used in setup/returns. Logos resolved server-side.
  const crmRefs: CrmInvestorRef[] = targets.map((t) => ({
    id: t.id,
    name: t.name,
    logoSrc: resolveLogoSrc(t.logo),
  }));
  const checkRows: OverviewCheck[] = checks.map((inv) => {
    const crmId = resolveCrmInvestorId(inv, crmRefs);
    return {
      id: inv.id ?? null,
      investor: inv.investor,
      amount: inv.amount,
      status: inv.status ?? "planned",
      crmId,
      logoSrc: crmId != null ? (crmRefs.find((c) => c.id === crmId)?.logoSrc ?? null) : null,
    };
  });

  // Fall back to the legacy source buckets only when no scenario carries a raise.
  const targetTotal = liveRound
    ? fill.target
    : sources.reduce((sum, s) => sum + s.targetAmount, 0);
  const committedTotal = liveRound
    ? secured
    : sources.reduce((sum, s) => sum + s.committedAmount, 0);
  const fillPct = targetTotal > 0 ? Math.round((committedTotal / targetTotal) * 100) : 0;

  // Stacked fill segments (paid / committed / planned), cumulative-capped so an
  // over-target round pins at 100% — same picture as setup's round summary.
  const paidPct = targetTotal > 0 ? Math.min(100, (paid / targetTotal) * 100) : 0;
  const committedPct =
    targetTotal > 0 ? Math.min(100 - paidPct, ((secured - paid) / targetTotal) * 100) : 0;
  const plannedPct =
    targetTotal > 0
      ? Math.min(100 - paidPct - committedPct, ((planned - secured) / targetTotal) * 100)
      : 0;

  const pipelineEmpty = targets.length === 0 && targetTotal === 0 && checks.length === 0;

  return (
    <>
      {/* 1. The confidence headline — round name + committed/target + % (+ fill bar). */}
      {pipelineEmpty ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-[15px] font-normal text-foreground">Your raise</h2>
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/40 p-10 text-center">
            <p className="text-sm text-foreground">No pipeline yet.</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add investors in{" "}
              <Link href="/crm/investors" className="text-primary underline-offset-2 hover:underline">
                the CRM
              </Link>{" "}
              to start tracking the raise.
            </p>
          </div>
        </section>
      ) : (
        <RaiseHeadline
          roundName={liveRound?.name ?? null}
          committedTotal={committedTotal}
          targetTotal={targetTotal}
          fillPct={fillPct}
          paid={paid}
          secured={secured}
          planned={planned}
          segments={{ paidPct, committedPct, plannedPct }}
          // No honest baseline snapshot exists yet, so omit the delta rather than
          // fabricate a "this week" number (confidence > delight).
          deltaThisWeek={null}
        />
      )}

      {/* 2. Needs you today — ranked deterministic signals, streamed. */}
      <Suspense fallback={<SkeletonBand height="h-40" />}>
        <NeedsYouTodayBand />
      </Suspense>

      {/* 3. Agent is waiting on you — pending proposals, streamed. */}
      <Suspense fallback={<SkeletonBand height="h-24" />}>
        <AgentWaitingBand />
      </Suspense>

      {/* 4. How the raise is filling — stats + checks + construction. */}
      {!pipelineEmpty ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-[15px] font-normal text-foreground">
            How the raise is filling
            {liveRound ? (
              <span className="ml-2 font-sans text-xs text-muted-foreground">· {liveRound.name}</span>
            ) : null}
          </h2>

          <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
            <StatCard label="Committed" value={usd(committedTotal)} sub={`${fillPct}% of ${usd(targetTotal)} target`} accent />
            <StatCard label="Remaining" value={usd(Math.max(0, targetTotal - committedTotal))} sub="left to fill" />
            <StatCard label="Targets" value={String(targets.length)} sub={`${engaged} engaged`} />
            <StatCard
              label="Committed investors"
              value={String(liveRound ? securedCount : targets.filter((t) => t.status === "Committed").length)}
              sub="checks signed"
            />
          </div>

          {checkRows.length > 0 ? <OverviewChecks checks={checkRows} /> : null}

          {sources.length > 0 ? (
            <div className="rounded-xl border bg-card p-4">
              <p className="text-xs font-medium text-muted-foreground">Round construction</p>
              <ul className="mt-3 divide-y">
                {sources.map((s) => {
                  const sourceFill = s.targetAmount > 0 ? Math.round((s.committedAmount / s.targetAmount) * 100) : 0;
                  return (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
                      <span className="min-w-0 truncate text-foreground">{s.label}</span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, sourceFill)}%` }} />
                        </span>
                        <span className="text-right tabular-nums text-muted-foreground">
                          {usd(s.committedAmount)} / {usd(s.targetAmount)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 5. What you keep — the active model, demoted to a calm strategic block. */}
      {model ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-heading text-[15px] font-normal text-foreground">
              What you keep
              <span className="ml-2 font-sans text-xs text-muted-foreground">· {activeInput!.name}</span>
            </h2>
            <Link href="/round/founder-outcomes" className="text-xs text-primary underline-offset-2 hover:underline">
              Model your round →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4">
            <ModelCardLink
              href="/round/founder-outcomes"
              label="Founder % final"
              value={pct(model.founder.founderPctFinal)}
              sub="Fully diluted at exit"
              accent
            />
            <ModelCardLink
              href="/round/founder-outcomes"
              label="Founding team"
              value={
                <span className="flex items-center gap-2">
                  {pct(model.founder.teamPctFinal)}
                  <Badge variant={teamMeetsFloor ? "default" : "destructive"}>
                    {teamMeetsFloor ? `≥ ${pct(teamFloor, 0)}` : `< ${pct(teamFloor, 0)}`}
                  </Badge>
                </span>
              }
              sub="Founders + co-founders"
            />
            <ModelCardLink
              href="/round/use-of-funds"
              label="Runway"
              value={months(model.useOfFunds.runwayMonths)}
              sub="At current burn"
            />
            <ModelCardLink
              href="/round/cap-table"
              label="Founder stake at exit"
              value={usdCompact(model.founder.founderRetainedValueAtExit)}
              sub="At the modeled exit"
            />
          </div>
        </section>
      ) : null}
    </>
  );
}
