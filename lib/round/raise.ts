/**
 * The shared read for "the live raise" — the single source of truth for
 * committed capital. Every surface that reports raise traction (overview,
 * CRM pipeline command center, setup) derives it from the active scenario's
 * investments, where setup's check statuses (planned → committed → paid)
 * live. The legacy round_sources buckets are display-only construction notes,
 * never the headline.
 */
import type { Scenario } from "@/db/schema";
import { raisingRoundId, roundFillSummary, type FillSummary } from "./select";
import { toScenarioInput, type EditableScenario } from "./serialize";
import type { Investment, Round } from "./types";

/** The active model everywhere: the default scenario, else the first. */
export function activeScenario(rows: Scenario[]): EditableScenario | null {
  const row = rows.find((r) => r.isDefault) ?? rows[0];
  return row ? toScenarioInput(row) : null;
}

export interface LiveRaise {
  /** The round being raised (setup's focus); null when the scenario has no rounds. */
  round: Round | null;
  /** That round's checks, in document order. */
  checks: Investment[];
  /** Target vs planned / secured (committed + paid) / paid for that round. */
  fill: FillSummary;
  /** How many checks are committed or paid. */
  securedCount: number;
}

const EMPTY_FILL = roundFillSummary({ target: 0, planned: 0, secured: 0, paid: 0 });

/**
 * Resolve the live raise from a scenario: the same round setup focuses on
 * (first round whose target isn't covered by secured money). When every
 * target is filled, the last round stands in so a finished raise reads 100%.
 */
export function liveRaise(input: EditableScenario | null): LiveRaise {
  if (!input) return { round: null, checks: [], fill: EMPTY_FILL, securedCount: 0 };
  const ordered = input.rounds
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const liveId =
    raisingRoundId(input.rounds, input.investments) ?? ordered[ordered.length - 1]?.id ?? null;
  const round = input.rounds.find((r) => r.id === liveId) ?? null;
  if (!round) return { round: null, checks: [], fill: EMPTY_FILL, securedCount: 0 };

  const checks = input.investments.filter((inv) => inv.roundId === round.id);
  let planned = 0;
  let secured = 0;
  let paid = 0;
  let securedCount = 0;
  for (const inv of checks) {
    planned += inv.amount;
    const status = inv.status ?? "planned";
    if (status !== "planned") {
      secured += inv.amount;
      securedCount += 1;
    }
    if (status === "paid") paid += inv.amount;
  }
  return {
    round,
    checks,
    fill: roundFillSummary({ target: round.targetAmount ?? 0, planned, secured, paid }),
    securedCount,
  };
}
