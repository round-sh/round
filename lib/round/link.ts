/**
 * Pure helpers linking CRM investors to round checks. Kept out of the pipeline
 * server-action module so they can be unit-tested and reused: a "use server"
 * file may only export async actions.
 */
import type { Investment, Round } from "./types";

/** Default SAFE valuation cap for a freshly-added check ($). */
export const DEFAULT_SAFE_CAP = 12_000_000;

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Find a round's check for a CRM investor: prefer the explicit `investorId`
 * link (set by the picker / "Add to SAFE"), and fall back to a case-insensitive
 * name match on still-unlinked checks so rows added before the link resolve.
 */
export function findInvestorCheck(
  checks: Investment[],
  roundId: number,
  investorId: number,
  investorName: string,
): Investment | undefined {
  const inRound = checks.filter((inv) => inv.roundId === roundId);
  return (
    inRound.find((inv) => inv.investorId === investorId) ??
    inRound.find(
      (inv) => inv.investorId == null && norm(inv.investor) === norm(investorName),
    )
  );
}

/** The slice of a CRM investor row needed to resolve links client-side. */
export type CrmInvestorRef = { id: number; name: string; logoSrc?: string | null };

/**
 * Resolve a check to its CRM investor id: the explicit link wins; otherwise a
 * case-insensitive name match catches checks created before linking existed
 * (e.g. commits synced by name). Returns null for placeholder names.
 */
export function resolveCrmInvestorId(
  investment: Pick<Investment, "investor" | "investorId">,
  crmInvestors: CrmInvestorRef[],
): number | null {
  if (investment.investorId != null) return investment.investorId;
  const name = norm(investment.investor);
  return crmInvestors.find((c) => norm(c.name) === name)?.id ?? null;
}

/**
 * Sum each CRM investor's secured (committed + paid) dollars across the given
 * round checks, keyed by CRM investor id. Checks are matched with the same
 * link logic used everywhere else (`resolveCrmInvestorId`: explicit link, else
 * name). Every investor with at least one resolved check appears in the map —
 * with 0 when all their checks are still planned — so callers can clear a stale
 * committed amount as well as set a new one. Free-typed (unresolved) checks are
 * skipped. Pass only the live round's checks.
 */
export function securedByInvestor(
  checks: Investment[],
  crmInvestors: CrmInvestorRef[],
): Map<number, number> {
  const out = new Map<number, number>();
  for (const inv of checks) {
    const id = resolveCrmInvestorId(inv, crmInvestors);
    if (id == null) continue;
    const status = inv.status ?? "planned";
    const secured = status === "committed" || status === "paid" ? inv.amount : 0;
    out.set(id, (out.get(id) ?? 0) + secured);
  }
  return out;
}

/** A planned, zero-amount check for an investor newly added to a round. */
export function plannedCheckFor(
  round: Round,
  investorId: number,
  investorName: string,
  id: number,
): Investment {
  const safe = round.kind === "safe";
  return {
    id,
    roundId: round.id,
    investorId,
    investor: investorName,
    amount: 0,
    instrument: safe ? "safe_post" : "equity",
    valuationCap: safe ? DEFAULT_SAFE_CAP : null,
    status: "planned",
  };
}
