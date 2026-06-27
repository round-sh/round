import { ApprovalsQueue } from "@/components/agent/approvals-queue";
import { readAgentLog } from "@/lib/agent/log";
import { buildProposalView, listPendingProposals } from "@/lib/agent/proposals";

export const dynamic = "force-dynamic";

/**
 * The agent approval queue. Server Component: fetch the pending proposals and
 * parse each into a serializable ProposalView (kind, summary, provenance, drift,
 * before→after field changes, impact line) plus the newest-first agent log, then
 * hand both to the interactive <ApprovalsQueue> leaf. All payload→human
 * translation lives in `buildProposalView`, so the page renders a typed view —
 * never a JSON dump — and the deltas computed at propose time finally surface.
 */
export default async function ApprovalsPage() {
  const proposals = listPendingProposals().map(buildProposalView);
  const log = readAgentLog(50);

  return <ApprovalsQueue proposals={proposals} log={log} />;
}
