import { eq } from "drizzle-orm";

import { db } from "../../db";
import { scenarios } from "../../db/schema";
import { nowIso } from "../format";
import { findInvestorCheck } from "./link";
import { activeScenario, liveRaise } from "./raise";
import { nextLocalId, serializeScenario, type EditableScenario } from "./serialize";
import type { Investment } from "./types";

/**
 * The one place that reconciles a CRM commit into the round model. Committed
 * capital has two representations — `investors.committedAmount` (the row a
 * founder edits in the pipeline) and the check inside the active scenario's
 * live-raise round (what the ledger, /overview, and the round-fill card read).
 * Keeping that in lockstep used to live as a private helper inside the pipeline
 * server action; it lives here so the UI, the CLI, and the agent can all call
 * the same logic instead of drifting.
 */

/** Persist a mutated investment list back onto the active scenario document. */
export function saveScenarioInvestments(input: EditableScenario, investments: Investment[]): void {
  const { id, isDefault: _isDefault, ...data } = { ...input, investments };
  void _isDefault;
  db.update(scenarios)
    .set({ data: serializeScenario(data), updatedAt: nowIso() })
    .where(eq(scenarios.id, id))
    .run();
}

/**
 * Mirror a CRM commit into the round model: upsert the investor's check in the
 * active scenario's live raise round so committed capital has one source of
 * truth. `amount` null (undo / clearing the commit) downgrades a committed check
 * back to planned; paid checks are never touched from here. No-op when there is
 * no active live-raise round.
 */
export function reconcileInvestorCommit(
  investorId: number,
  investorName: string,
  amount: number | null,
): void {
  const rows = db.select().from(scenarios).all();
  const input = activeScenario(rows);
  const { round } = liveRaise(input);
  if (!input || !round) return;

  const existing = findInvestorCheck(input.investments, round.id, investorId, investorName);

  let investments: Investment[];
  if (amount != null) {
    investments = existing
      ? input.investments.map((inv) =>
          inv === existing
            ? { ...inv, investorId, amount, status: inv.status === "paid" ? "paid" : "committed" }
            : inv,
        )
      : [
          ...input.investments,
          {
            id: nextLocalId(input.investments),
            roundId: round.id,
            investorId,
            investor: investorName.trim(),
            amount,
            instrument: round.kind === "priced" ? "equity" : "safe_post",
            status: "committed",
          },
        ];
  } else {
    if (!existing || existing.status !== "committed") return;
    investments = input.investments.map((inv) =>
      inv === existing ? { ...inv, status: "planned" } : inv,
    );
  }

  saveScenarioInvestments(input, investments);
}
