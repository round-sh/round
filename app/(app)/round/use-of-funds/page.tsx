import { db } from "@/db";
import { scenarios } from "@/db/schema";
import { UseOfFundsClient } from "@/components/round/use-of-funds/use-of-funds-client";
import type { SpendProposal } from "@/components/round/use-of-funds/proposed-moves";
import { listPendingProposals, payloadRunwayDelta } from "@/lib/agent/proposals";
import { activeScenario } from "@/lib/round/raise";
import type { SpendItem } from "@/lib/round/types";

import { approveRoundProposal, dismissRoundProposal } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Server shell: the round model lives in RoundProvider (mounted by the round
 * layout), but pending agent moves are global DB data — fetched here and handed
 * to the client as a plain snapshot so the page reads as agent-native. Approve /
 * dismiss reuse the round layout's proposal actions (apply / reject → revalidate).
 */
export default async function Page() {
  const active = activeScenario(await db.select().from(scenarios).all());
  const spendById = new Map<number, SpendItem>(
    (active?.spend ?? []).flatMap((s) => (s.id != null ? [[s.id, s] as const] : [])),
  );

  // Pending spend.* moves, flattened to what the proposed-moves card renders:
  // the summary, the line affected, and the deterministic runway before→after.
  const proposals: SpendProposal[] = listPendingProposals()
    .filter((p) => p.kind.startsWith("spend."))
    .map((p) => {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(p.payload) as Record<string, unknown>;
      } catch {
        payload = {};
      }
      const runway = payloadRunwayDelta(p.kind, payload);

      // The line the move touches: the new item's label (add) or the existing
      // row's label (update / remove), looked up by id from the live plan.
      let line: string | null = null;
      if (p.kind === "spend.add") {
        line = (payload.item as SpendItem | undefined)?.label ?? null;
      } else if (typeof payload.id === "number") {
        line = spendById.get(payload.id)?.label ?? null;
      }

      return { id: p.id, kind: p.kind, summary: p.summary, line, runway };
    });

  return (
    <UseOfFundsClient
      proposals={proposals}
      onApprove={approveRoundProposal}
      onDismiss={dismissRoundProposal}
    />
  );
}
