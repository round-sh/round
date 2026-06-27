import type { Scenario } from "@/db/schema";
import { GROWTH_BASELINE } from "./benchmarks";
import { DEFAULT_TEAM_FLOOR } from "./constants";
import { withRevenueDefaults } from "./revenue-defaults";
import type { ScenarioInput } from "./types";

/** A full editable scenario as used by the engine + UI (carries id + isDefault). */
export type EditableScenario = ScenarioInput & { id: number; isDefault: boolean };

/** The shape stored in `scenarios.data` — the ScenarioInput minus identity fields. */
export type ScenarioData = Omit<ScenarioInput, "id" | "name">;

/** Assign a stable id to any child row missing one (max existing + sequential). */
function ensureIds<T extends { id?: number }>(rows: T[]): T[] {
  let max = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
  return rows.map((r) => (r.id != null ? r : { ...r, id: ++max }));
}

export function toScenarioInput(row: Scenario): EditableScenario {
  const data = JSON.parse(row.data) as ScenarioData;
  // Seeded/legacy documents may lack child-row ids; backfill so keys, per-check
  // ownership matching, and edit/remove-by-id are always reliable.
  return {
    ...data,
    teamFloor: data.teamFloor ?? DEFAULT_TEAM_FLOOR,
    budgetFollowsRaise: data.budgetFollowsRaise ?? true,
    serviceFeePct: data.serviceFeePct ?? 0,
    debtPayoff: data.debtPayoff ?? 0,
    // Revenue benchmarking — default AI-native / base stance / 40% growth so
    // existing scenario documents light up the Revenue page without a migration.
    revenueSegment: data.revenueSegment ?? "ai_native",
    multipleStance: data.multipleStance ?? "base",
    growthAtExit: data.growthAtExit ?? GROWTH_BASELINE,
    // Revenue model — substitute the seeded default so legacy/seeded documents
    // light up the Growth page without a migration; backfill tier ids.
    revenue: withRevenueDefaults(data.revenue),
    founders: ensureIds(data.founders),
    rounds: ensureIds(data.rounds),
    investments: ensureIds(data.investments),
    grants: ensureIds(data.grants),
    spend: ensureIds(data.spend),
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
  };
}

export function toScenarioData(input: ScenarioInput): ScenarioData {
  // Strip identity; persist only the model document.
  const { id: _id, name: _name, ...data } = input;
  void _id;
  void _name;
  return data;
}

export function serializeScenario(input: ScenarioInput): string {
  return JSON.stringify(toScenarioData(input));
}

/** Next free local id for a child row within a scenario document. */
export function nextLocalId(rows: { id?: number }[]): number {
  return rows.reduce((max, r) => Math.max(max, r.id ?? 0), 0) + 1;
}
