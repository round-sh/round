import { db } from "@/db";
import { investors } from "@/db/schema";
import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { ReturnsClient } from "@/components/round/returns/returns-client";
import type { ExitProposal } from "@/components/round/returns/agent-exit-proposal";
import { listPendingProposals, payloadFounderNetDelta } from "@/lib/agent/proposals";
import type { CrmInvestorRef } from "@/lib/round/link";

import { approveRoundProposal, dismissRoundProposal } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Server shell: the round model lives in RoundProvider (mounted by the round
 * layout); this page contributes the CRM roster (so payout rows can tell a real,
 * linked investor from a placeholder name) and the single pending exit-assumption
 * proposal, flattened from the same proposal source the other round pages read.
 * Approve / dismiss reuse the round layout's apply / reject actions.
 */
export default async function Page() {
  const rows = await db.select().from(investors).all();
  const crmInvestors: CrmInvestorRef[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    logoSrc: resolveLogoSrc(r.logo),
  }));

  // The newest pending exit-assumption move, flattened to what the strip needs.
  // listPendingProposals returns newest-first, so the first match is the latest.
  const pending = listPendingProposals().find((p) => p.kind === "returns.assumptions");
  let proposal: ExitProposal | null = null;
  if (pending) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(pending.payload) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    proposal = {
      id: pending.id,
      summary: pending.summary,
      impact: payloadFounderNetDelta(pending.kind, payload),
    };
  }

  return (
    <ReturnsClient
      crmInvestors={crmInvestors}
      proposal={proposal}
      onApprove={approveRoundProposal}
      onDismiss={dismissRoundProposal}
    />
  );
}
