import { z } from "zod";

import { months, usd } from "../../../format";
import { withRevenueDefaults } from "../../../round/revenue-defaults";
import type { Round, ScenarioInput, SpendItem } from "../../../round/types";
import type { FounderNetDelta, RunwayDelta } from "../../proposal-payloads";
import { fieldLabel, fieldValue } from "../format";
import {
  activeScenarioUpdatedAt,
  patchActiveScenario,
  readActiveScenario,
  saveActiveScenario,
  saveActiveSpend,
  activeSpend,
} from "../shared";
import type { ProposalChange, ProposalHandler } from "../types";

/**
 * The scenario-document kinds — round terms, check status, exit/returns
 * assumptions, the revenue model, and the use-of-funds spend plan. The round
 * model lives in one JSON document, so every apply here is a re-serialize of the
 * active scenario through the shared helpers. All are irreversible by policy
 * (they rewrite the model) and gated behind an explicit confirm.
 */

// ─── shared view bits ────────────────────────────────────────────────────────

function runwayImpact(runway?: RunwayDelta): string | undefined {
  if (!runway || typeof runway.before !== "number" || typeof runway.after !== "number") return undefined;
  const dir = runway.after < runway.before ? "shortens" : "extends";
  return `${dir} runway ${months(runway.before)} → ${months(runway.after)}`;
}

function netImpact(impact?: FounderNetDelta): string | undefined {
  if (!impact || typeof impact.founderNetBefore !== "number" || typeof impact.founderNetAfter !== "number")
    return undefined;
  const delta = impact.founderNetAfter - impact.founderNetBefore;
  const sign = delta >= 0 ? "+" : "−";
  return `founder net ${sign}${usd(Math.abs(delta))}`;
}

/** Map patch entries to before:"—" rows, optionally dropping null values. */
function proposedRows(obj: Record<string, unknown>, dropNull: boolean): ProposalChange[] {
  return Object.entries(obj)
    .filter(([key]) => key !== "id")
    .filter(([, v]) => !dropNull || v != null)
    .map(([key, after]) => ({ field: fieldLabel(key), before: "—", after: fieldValue(key, after) }));
}

// ─── round.terms ─────────────────────────────────────────────────────────────

const RoundTermsSchema = z.object({
  roundId: z.number(),
  patch: z.record(z.string(), z.unknown()),
});

export const roundTermsHandler: ProposalHandler<{ roundId: number; patch: Partial<Round> }> = {
  kind: "round.terms",
  label: "Round terms",
  schema: RoundTermsSchema as unknown as z.ZodType<{ roundId: number; patch: Partial<Round> }>,
  apply: (p) => {
    const input = readActiveScenario();
    const round = input.rounds.find((r) => r.id === p.roundId);
    if (!round) throw new Error(`round.terms: round #${p.roundId} not found in the active scenario.`);
    // Only writable Round fields can be patched — never the id.
    const { id: _id, ...writable } = p.patch;
    void _id;
    const rounds = input.rounds.map((r) => (r.id === p.roundId ? { ...r, ...writable } : r));
    saveActiveScenario(input, rounds, input.investments);
    return `Updated round "${round.name}".`;
  },
  changes: (p) => proposedRows((p.patch as Record<string, unknown>) ?? {}, false),
  touchedUpdatedAt: activeScenarioUpdatedAt,
  roundId: (p) => p.roundId ?? null,
};

// ─── round.checkStatus ───────────────────────────────────────────────────────

const CheckStatusSchema = z.object({
  roundId: z.number(),
  investmentId: z.number(),
  status: z.enum(["planned", "committed", "paid"]),
});
type CheckStatus = z.infer<typeof CheckStatusSchema>;

export const roundCheckStatusHandler: ProposalHandler<CheckStatus> = {
  kind: "round.checkStatus",
  label: "Check status",
  schema: CheckStatusSchema,
  apply: (p) => {
    const input = readActiveScenario();
    const check = input.investments.find((inv) => inv.id === p.investmentId && inv.roundId === p.roundId);
    if (!check) {
      throw new Error(`round.checkStatus: check #${p.investmentId} not found in round #${p.roundId}.`);
    }
    const investments = input.investments.map((inv) =>
      inv.id === p.investmentId ? { ...inv, status: p.status } : inv,
    );
    saveActiveScenario(input, input.rounds, investments);
    return `Marked "${check.investor}" ${p.status}.`;
  },
  changes: (p) => [{ field: "Status", before: "—", after: fieldValue("status", p.status) }],
  touchedUpdatedAt: activeScenarioUpdatedAt,
  roundId: (p) => p.roundId ?? null,
};

// ─── returns.assumptions ─────────────────────────────────────────────────────

const ReturnsSchema = z.object({
  patch: z.object({
    exitValuation: z.number().optional(),
    capGainsTaxPct: z.number().optional(),
    applyQsbs: z.boolean().optional(),
    qsbsCapPerHolder: z.number().optional(),
  }),
  impact: z
    .object({ founderNetBefore: z.number(), founderNetAfter: z.number() })
    .optional(),
});
type Returns = z.infer<typeof ReturnsSchema>;

export const returnsAssumptionsHandler: ProposalHandler<Returns> = {
  kind: "returns.assumptions",
  label: "Exit assumptions",
  schema: ReturnsSchema,
  apply: (p) => {
    const input = readActiveScenario();
    const next: Partial<ScenarioInput> = {};
    if (typeof p.patch.exitValuation === "number") next.exitValuation = p.patch.exitValuation;
    if (typeof p.patch.capGainsTaxPct === "number") next.capGainsTaxPct = p.patch.capGainsTaxPct;
    if (typeof p.patch.applyQsbs === "boolean") next.applyQsbs = p.patch.applyQsbs;
    if (typeof p.patch.qsbsCapPerHolder === "number") next.qsbsCapPerHolder = p.patch.qsbsCapPerHolder;
    if (Object.keys(next).length === 0) {
      throw new Error("returns.assumptions: no recognized levers to apply");
    }
    patchActiveScenario(next);
    return `Applied exit assumptions to "${input.name}".`;
  },
  impact: (p) => netImpact(p.impact),
  touchedUpdatedAt: activeScenarioUpdatedAt,
};

// ─── growth.assumptions ──────────────────────────────────────────────────────

const GrowthSchema = z.object({
  patch: z.record(z.string(), z.unknown()),
  rationale: z.string().optional(),
});

export const growthAssumptionsHandler: ProposalHandler<{ patch: Record<string, unknown> }> = {
  kind: "growth.assumptions",
  label: "Revenue model",
  schema: GrowthSchema as unknown as z.ZodType<{ patch: Record<string, unknown> }>,
  apply: (p) => {
    const input = readActiveScenario();
    const revenue = withRevenueDefaults({ ...withRevenueDefaults(input.revenue), ...p.patch });
    patchActiveScenario({ revenue });
    return `Updated the revenue model on "${input.name}".`;
  },
  // No touchedUpdatedAt: growth edits don't drift-check (matches prior behavior).
};

// ─── spend.add / spend.update / spend.remove ─────────────────────────────────

const SpendAddSchema = z.object({
  item: z.object({ label: z.string().min(1), category: z.string().min(1) }).passthrough(),
  runway: z.object({ before: z.number(), after: z.number() }).optional(),
});
const SpendUpdateSchema = z.object({
  id: z.number(),
  patch: z.record(z.string(), z.unknown()),
  runway: z.object({ before: z.number(), after: z.number() }).optional(),
});
const SpendRemoveSchema = z.object({
  id: z.number(),
  runway: z.object({ before: z.number(), after: z.number() }).optional(),
});

export const spendAddHandler: ProposalHandler<{ item: SpendItem; runway?: RunwayDelta }> = {
  kind: "spend.add",
  label: "New spend line",
  schema: SpendAddSchema as unknown as z.ZodType<{ item: SpendItem; runway?: RunwayDelta }>,
  apply: (p) => {
    const spend = activeSpend();
    // Drop any caller-supplied id so the engine mints a fresh stable one.
    const { id: _id, ...row } = p.item;
    void _id;
    saveActiveSpend([...spend, row as SpendItem]);
    return `Added spend line "${p.item.label}".`;
  },
  changes: (p) => proposedRows((p.item as unknown as Record<string, unknown>) ?? {}, true),
  impact: (p) => runwayImpact(p.runway),
  touchedUpdatedAt: activeScenarioUpdatedAt,
};

export const spendUpdateHandler: ProposalHandler<{
  id: number;
  patch: Partial<SpendItem>;
  runway?: RunwayDelta;
}> = {
  kind: "spend.update",
  label: "Spend update",
  schema: SpendUpdateSchema as unknown as z.ZodType<{ id: number; patch: Partial<SpendItem>; runway?: RunwayDelta }>,
  apply: (p) => {
    const spend = activeSpend();
    const target = spend.find((r) => r.id === p.id);
    if (!target) throw new Error(`spend.update: line #${p.id} not found in the active scenario.`);
    const { id: _id, ...writable } = p.patch;
    void _id;
    saveActiveSpend(spend.map((r) => (r.id === p.id ? { ...r, ...writable } : r)));
    return `Updated spend line "${target.label}".`;
  },
  changes: (p) => proposedRows((p.patch as Record<string, unknown>) ?? {}, false),
  impact: (p) => runwayImpact(p.runway),
  touchedUpdatedAt: activeScenarioUpdatedAt,
};

export const spendRemoveHandler: ProposalHandler<{ id: number; runway?: RunwayDelta }> = {
  kind: "spend.remove",
  label: "Spend cut",
  schema: SpendRemoveSchema as unknown as z.ZodType<{ id: number; runway?: RunwayDelta }>,
  apply: (p) => {
    const spend = activeSpend();
    const target = spend.find((r) => r.id === p.id);
    if (!target) throw new Error(`spend.remove: line #${p.id} not found in the active scenario.`);
    saveActiveSpend(spend.filter((r) => r.id !== p.id));
    return `Removed spend line "${target.label}".`;
  },
  impact: (p) => runwayImpact(p.runway),
  touchedUpdatedAt: activeScenarioUpdatedAt,
};
