import { GrowthClient, type GrowthProposal } from "@/components/growth/growth-client";
import { listPendingProposals } from "@/lib/agent/proposals";

import { approveGrowthProposal, dismissGrowthProposal } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Server shell. The revenue model lives in RoundProvider (mounted by the growth
 * layout), so this only fetches the agent's pending revenue-model critiques and
 * hands them, plus the approve/dismiss actions, to the client.
 */
export default async function Page() {
  const proposals: GrowthProposal[] = listPendingProposals()
    .filter((p) => p.kind.startsWith("growth."))
    .map((p) => ({ id: p.id, summary: p.summary }));

  return (
    <GrowthClient
      proposals={proposals}
      onApprove={approveGrowthProposal}
      onDismiss={dismissGrowthProposal}
    />
  );
}
