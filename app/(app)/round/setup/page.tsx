import { db } from "@/db";
import { investors, roundSources, scenarios } from "@/db/schema";
import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { SetupClient } from "@/components/round/setup/setup-client";
import type { InvestorOption } from "@/components/round/setup/investor-combobox";
import type { RoundProposal } from "@/components/round/setup/setup-client";
import type { RoundTraction } from "@/components/round/setup/round-summary";
import { listPendingProposals, payloadRoundId } from "@/lib/agent/proposals";
import { activeScenario } from "@/lib/round/raise";
import { COMMITTED_STATUS, ENGAGED_STATUSES } from "@/lib/crm/status";

export const dynamic = "force-dynamic";

/**
 * Server shell: the round model lives in RoundProvider (mounted by the round
 * layout), but raise traction is global DB data — pipeline buckets + investor
 * CRM — so it's fetched here and handed to the client as a plain snapshot.
 */
export default async function Page() {
  const sources = await db.select().from(roundSources).all();
  const targets = await db.select().from(investors).all();

  const traction: RoundTraction = {
    targetTotal: sources.reduce((sum, s) => sum + s.targetAmount, 0),
    committedTotal: targets.reduce((sum, t) => sum + (t.committedAmount ?? 0), 0),
    sourceCount: sources.length,
    crmCommitted: targets.filter((t) => t.status === COMMITTED_STATUS).length,
    crmEngaged: targets.filter((t) => ENGAGED_STATUSES.has(t.status)).length,
  };

  // The SAFE form links checks back to these CRM rows by id.
  const investorOptions: InvestorOption[] = targets
    .map((t) => ({ id: t.id, name: t.name, logoSrc: resolveLogoSrc(t.logo) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Pending agent moves about the round (round.terms / round.checkStatus),
  // scoped to the rounds in the active scenario. Fetched server-side and handed
  // to the client as a plain snapshot so the banner has real moves to surface.
  const active = activeScenario(await db.select().from(scenarios).all());
  const roundIds = new Set(active?.rounds.map((r) => r.id) ?? []);
  const roundProposals: RoundProposal[] = listPendingProposals()
    .filter((p) => p.kind.startsWith("round."))
    .map((p) => {
      let roundId: number | null = null;
      try {
        roundId = payloadRoundId(p.kind, JSON.parse(p.payload) as Record<string, unknown>);
      } catch {
        roundId = null;
      }
      return { id: p.id, kind: p.kind, summary: p.summary, roundId };
    })
    .filter((p) => p.roundId == null || roundIds.has(p.roundId));

  return (
    <SetupClient
      traction={traction}
      investorOptions={investorOptions}
      roundProposals={roundProposals}
    />
  );
}
