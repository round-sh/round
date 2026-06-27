"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { investors, scenarios } from "@/db/schema";
import { applyProposal, createProposal, rejectProposal } from "@/lib/agent/proposals";
import { securedByInvestor } from "@/lib/round/link";
import { activeScenario, liveRaise } from "@/lib/round/raise";
import { serializeScenario } from "@/lib/round/serialize";
import type { ScenarioInput } from "@/lib/round/types";

export type RoundActionResult = { ok: boolean; error?: string };

/**
 * Push the live round's committed dollars back onto CRM investor rows, so the
 * pipeline board (which reads `investors.committed_amount`) reflects checks
 * edited in Setup — the round is the single source of truth for committed
 * capital (see lib/round/raise.ts). Only the default scenario syncs; alternate
 * what-if scenarios never mutate investor records. Returns true if anything
 * changed (so the caller can revalidate the pipeline).
 *
 * Deliberately writes only the dollar amount, not `status`: nudging cards
 * between board columns from a Setup edit would be surprising. Markdown/git
 * snapshots are skipped here too — this runs on a debounced autosave, so a
 * commit per keystroke-batch would be noise; the profile resyncs on the next
 * explicit investor action.
 */
function syncRoundCommitsToCrm(savedId: number): boolean {
  const rows = db.select().from(scenarios).all();
  const activeRow = rows.find((r) => r.isDefault) ?? rows[0];
  if (!activeRow || activeRow.id !== savedId) return false;

  const active = activeScenario(rows);
  const { round, checks } = liveRaise(active);
  if (!round) return false;

  const roster = db.select({ id: investors.id, name: investors.name }).from(investors).all();
  const secured = securedByInvestor(checks, roster);

  let changed = false;
  for (const [investorId, amount] of secured) {
    const next = amount > 0 ? amount : null;
    const cur = db
      .select({ committedAmount: investors.committedAmount })
      .from(investors)
      .where(eq(investors.id, investorId))
      .get();
    if (cur && cur.committedAmount !== next) {
      db.update(investors)
        .set({ committedAmount: next, updatedAt: new Date().toISOString() })
        .where(eq(investors.id, investorId))
        .run();
      changed = true;
    }
  }
  return changed;
}

/** Persist the full scenario document (name + model). */
export async function saveScenario(id: number, input: ScenarioInput) {
  db.update(scenarios)
    .set({ name: input.name, data: serializeScenario(input), updatedAt: new Date().toISOString() })
    .where(eq(scenarios.id, id))
    .run();
  revalidatePath("/round", "layout");

  if (syncRoundCommitsToCrm(id)) {
    for (const p of ["/crm/pipeline", "/crm/investors", "/overview"]) revalidatePath(p);
  }
}

// ─── Agent proposal review, inline on the round pages ────────────────────────

/**
 * Approve a pending `round.*` proposal from the setup page: apply it (which
 * writes through the active scenario document) and revalidate the round layout
 * plus the pipeline surfaces a committed check feeds.
 */
export async function approveRoundProposal(id: number): Promise<RoundActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/round", "layout");
  for (const p of ["/crm/pipeline", "/crm/investors", "/overview", "/agent/approvals"]) {
    revalidatePath(p);
  }
  return { ok: true };
}

/** Which generative equity task the founder is asking the agent to draft. */
export type EquityAsk = "pool-refresh" | "grant-ladder";

/**
 * Delegate a generative equity task to the agent. Like the pipeline's
 * `createAgentAskProposal`, this only queues a `tasks.add` request — the local
 * Claude writes the actual pool refresh / grant ladder and the founder reviews
 * it in Approvals. The page passes the live numbers so the task text is concrete.
 */
export async function proposeEquity(
  ask: EquityAsk,
  context: { scenarioName: string; finalLabel: string; teamPct: number; floor: number; targetPoolShares?: number },
): Promise<RoundActionResult> {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  try {
    if (ask === "pool-refresh") {
      const target =
        context.targetPoolShares != null
          ? ` (≈${context.targetPoolShares.toLocaleString()} unallocated shares)`
          : "";
      createProposal({
        kind: "tasks.add",
        summary: `Propose an option-pool refresh for ${context.scenarioName}`,
        payload: {
          task: {
            text:
              `Refresh the option pool for "${context.scenarioName}" so the team still clears its ` +
              `${pct(context.floor)} floor at ${context.finalLabel} (team is ${pct(context.teamPct)} today)${target}.`,
          },
        },
      });
    } else {
      createProposal({
        kind: "tasks.add",
        summary: `Draft a grant ladder for ${context.scenarioName}`,
        payload: {
          task: {
            text:
              `Draft a grant ladder (per-level equity packages, vesting, cliffs) for "${context.scenarioName}" ` +
              `that keeps the team above its ${pct(context.floor)} floor at ${context.finalLabel}.`,
          },
        },
      });
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/round", "layout");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/**
 * Delegate a cap-table reconciliation to the agent. Mirrors `proposeEquity`:
 * it only queues a `tasks.add` request — the local Claude inspects the model
 * and proposes the fix (a missing round, a stale grant, a pool mismatch), and
 * the founder reviews it in Approvals. No in-app math runs here; the page hands
 * over the concrete deterministic signal so the task text is specific.
 */
export async function proposeReconcile(
  context: { scenarioName: string; finalLabel: string; offBy: number },
): Promise<RoundActionResult> {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const direction = context.offBy >= 0 ? "over" : "under";
  try {
    createProposal({
      kind: "tasks.add",
      summary: `Reconcile the cap table for ${context.scenarioName}`,
      payload: {
        task: {
          text:
            `Ownership in "${context.scenarioName}" totals ${pct(1 + context.offBy)} at ${context.finalLabel} ` +
            `(${direction} by ${pct(Math.abs(context.offBy))}). Find why it doesn't sum to 100% — a missing or ` +
            `mis-priced round, a stale grant, or a pool that didn't refresh — and propose the fix.`,
        },
      },
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/round", "layout");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/** Dismiss a pending `round.*` proposal without applying it. */
export async function dismissRoundProposal(id: number): Promise<RoundActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/round", "layout");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/** Duplicate a scenario document under a new name; returns the new id. */
export async function duplicateScenario(id: number, name: string) {
  const src = db.select().from(scenarios).where(eq(scenarios.id, id)).get();
  if (!src) return;
  const [created] = db
    .insert(scenarios)
    .values({ name, isDefault: false, data: src.data })
    .returning({ id: scenarios.id })
    .all();
  revalidatePath("/round", "layout");
  return created.id;
}
