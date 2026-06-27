import { and, eq } from "drizzle-orm";

import { db } from "../../../db";
import { contacts, investors, scenarios, type Investor } from "../../../db/schema";
import { nowIso } from "../../format";
import { writeInvestorProfile } from "../../markdown/sync";
import { activeScenario } from "../../round/raise";
import { serializeScenario, type EditableScenario } from "../../round/serialize";
import type { Investment, Round, ScenarioInput, SpendItem } from "../../round/types";

/**
 * Shared, db-touching helpers used across proposal handlers: workspace
 * timestamping, investor-profile mirroring, the last-contact shortcut, and the
 * active-scenario read/write that the round/spend/returns/growth kinds all
 * re-serialize through. Kept in one place so the apply order can't drift.
 */

// Re-exported so handlers can keep importing the timestamp + coercion helpers
// from one place alongside the db-touching apply helpers below.
export { nowIso };

/** Trim a value to a non-empty string, or null (the agent's "blank → null" rule). */
export function trimOrNull(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

/** Re-mirror an investor's markdown profile from its current row (best-effort). */
export function syncProfile(investorId: number): void {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get() as
    | Investor
    | undefined;
  if (inv) writeInvestorProfile(inv);
}

/**
 * Advance an investor's `lastContactAt` shortcut to `date` when that date is in
 * the past and newer than what's stored — the same staleness bookkeeping a past
 * meeting or inbound email both want. Future-dated contact (a booked meeting, a
 * scheduled send) is ignored: it isn't contact yet. No-op without both args.
 */
export function bumpLastContact(investorId: number | null, date: string | null): void {
  if (!investorId || !date) return;
  const day = date.slice(0, 10);
  if (day > nowIso().slice(0, 10)) return; // future-dated — not contact yet
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (inv && (!inv.lastContactAt || inv.lastContactAt.slice(0, 10) < day)) {
    db.update(investors)
      .set({ lastContactAt: day, updatedAt: nowIso() })
      .where(eq(investors.id, investorId))
      .run();
  }
}

/** Clear the primary flag on an org's contacts — at most one is primary. */
export function clearPrimaryContacts(investorId: number): void {
  db.update(contacts)
    .set({ primary: false, updatedAt: nowIso() })
    .where(and(eq(contacts.investorId, investorId), eq(contacts.primary, true)))
    .run();
}

/** The active scenario document (throws if there is none to write to). */
export function readActiveScenario(): EditableScenario {
  const input = activeScenario(db.select().from(scenarios).all());
  if (!input) throw new Error("No active scenario to write to.");
  return input;
}

/**
 * updatedAt of the active scenario row, for drift detection — one read: parse
 * the active scenario and pull its row's timestamp from the same result set.
 */
export function activeScenarioUpdatedAt(): string | null {
  const rows = db.select().from(scenarios).all();
  const input = activeScenario(rows);
  if (!input?.id) return null;
  return rows.find((r) => r.id === input.id)?.updatedAt ?? null;
}

/**
 * Persist a mutated scenario document back to its row. The round model lives in
 * one JSON document, so a round/check/spend edit is just a re-serialize.
 */
export function saveActiveScenario(
  input: EditableScenario,
  rounds: Round[],
  investments: Investment[],
): void {
  const next = { ...input, rounds, investments };
  db.update(scenarios)
    .set({ data: serializeScenario(next), updatedAt: nowIso() })
    .where(eq(scenarios.id, input.id))
    .run();
}

/** Re-serialize the active scenario with a partial patch of scenario globals. */
export function patchActiveScenario(patch: Partial<ScenarioInput>): EditableScenario {
  const input = readActiveScenario();
  db.update(scenarios)
    .set({ data: serializeScenario({ ...input, ...patch }), updatedAt: nowIso() })
    .where(eq(scenarios.id, input.id))
    .run();
  return input;
}

/** Current spend rows of the active scenario (with their stable ids). */
export function activeSpend(): SpendItem[] {
  return readActiveScenario().spend;
}

/** Persist a mutated spend list back to the active scenario document. */
export function saveActiveSpend(next: SpendItem[]): void {
  const input = readActiveScenario();
  db.update(scenarios)
    .set({ data: serializeScenario({ ...input, spend: next }), updatedAt: nowIso() })
    .where(eq(scenarios.id, input.id))
    .run();
}
