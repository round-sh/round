/**
 * Headless batch-enrichment core — the shared pipeline behind both the
 * `ws:enrich` script (scripts/workspace/enrich-batch.ts) and the `round refresh`
 * CLI command. It reuses the exact functions the investors-table enrich stepper
 * uses (no new enrichment logic), so all three surfaces stay identical:
 *
 *   1. researchFund + researchPeople (Exa)        → fund/people metadata
 *   2. fetchInvestorSignals (Exa)                  → web signals (direct insert)
 *   3. generateSignalsDigest + synthesizeFit (Claude, if ANTHROPIC_API_KEY)
 *   4. buildEnrichmentPatch → createProposal       → reviewable investors.update
 *   5. fetchAndCacheInvestorLogo                   → mark (direct)
 *
 * Field enrichment lands as an "Enrichment:" proposal the founder approves
 * field-by-field in Agent → Approvals; signals + logos write directly (additive,
 * exactly as the UI does). Pull-only research — no founder data leaves the box.
 */

import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "../../db";
import { nowIso } from "../format";
import { agentActions, investors, investorSignals, type Investor } from "../../db/schema";
import { generateSignalsDigest, MAX_DIGEST_SIGNALS } from "../ai/signals-digest";
import { createProposal, rejectProposal } from "../agent/proposals";
import { fetchAndCacheInvestorLogo } from "../investors/logo";
import { fetchInvestorSignals } from "../signals/exa";
import {
  buildEnrichmentPatch,
  researchFund,
  researchPeople,
  synthesizeFit,
  type AiSynthesis,
} from "./investor";

const ENRICHMENT_SUMMARY_PREFIX = "Enrichment:";

/** What's missing on a row — also the human reason it's an enrichment target. */
export function investorGaps(inv: Investor): string[] {
  const g: string[] = [];
  if (!inv.about) g.push("about");
  if (!inv.whyFit) g.push("whyFit");
  if (!inv.talkingPoints) g.push("talkingPoints");
  if (!inv.signalsFetchedAt) g.push("signals");
  // No X handle → the investor is invisible to the Engage feed (its virtual list
  // is the set of CRM handles). Treat that as a gap so enrichment discovers it.
  if (!inv.xHandle) g.push("xHandle");
  return g;
}

/** Investor ids that already have a pending "Enrichment:" proposal awaiting review. */
function pendingEnrichmentIds(): Set<number> {
  const ids = new Set<number>();
  const pending = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, "investors.update"), eq(agentActions.status, "pending")))
    .all();
  for (const row of pending) {
    if (!row.summary.startsWith(ENRICHMENT_SUMMARY_PREFIX)) continue;
    try {
      const id = (JSON.parse(row.payload) as { id?: number }).id;
      if (typeof id === "number") ids.add(id);
    } catch {
      /* ignore unparseable rows */
    }
  }
  return ids;
}

/**
 * Resolve the enrichment target set: explicit `ids` win (no skipping), then
 * `onlyNew` (MatCap), else sparse/under-enriched. For the non-explicit modes we
 * skip rows that already have a pending enrichment proposal, so re-running
 * resumes where it left off instead of redoing the same investors.
 */
export function selectEnrichmentTargets(
  rows: Investor[],
  opts: { ids?: number[] | null; onlyNew?: boolean; limit?: number | null } = {},
): Investor[] {
  const cap = (t: Investor[]) => (opts.limit && opts.limit > 0 ? t.slice(0, opts.limit) : t);
  if (opts.ids && opts.ids.length > 0) return cap(rows.filter((r) => opts.ids!.includes(r.id)));
  const done = pendingEnrichmentIds();
  if (opts.onlyNew) return cap(rows.filter((r) => r.notes?.includes("MatCap") && !done.has(r.id)));
  // Highest-value targets first (starred, then tier A→B→C) so a budget-limited
  // backfill closes the investors who matter most to the raise before it caps.
  const sparse = rows
    .filter((r) => investorGaps(r).length > 0 && !done.has(r.id))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || (a.tier ?? "Z").localeCompare(b.tier ?? "Z"));
  return cap(sparse);
}

/** Insert any new signals (dedup by url) and stamp signalsFetchedAt. Direct write. */
async function refreshSignals(inv: Investor): Promise<number> {
  const fetched = await fetchInvestorSignals(inv);
  const existing = new Set(
    db
      .select({ url: investorSignals.url })
      .from(investorSignals)
      .where(eq(investorSignals.investorId, inv.id))
      .all()
      .map((r) => r.url)
      .filter(Boolean),
  );
  const fresh = fetched.filter((s) => !s.url || !existing.has(s.url));
  if (fresh.length > 0) db.insert(investorSignals).values(fresh).run();
  db.update(investors).set({ signalsFetchedAt: nowIso() }).where(eq(investors.id, inv.id)).run();
  return fresh.length;
}

/** Generate + store the signals digest (best-effort). Direct write. */
async function refreshDigest(inv: Investor): Promise<void> {
  const all = db
    .select()
    .from(investorSignals)
    .where(eq(investorSignals.investorId, inv.id))
    .orderBy(
      sql`${investorSignals.publishedAt} IS NULL`,
      desc(investorSignals.publishedAt),
      desc(investorSignals.fetchedAt),
    )
    .all();
  if (all.length === 0) return;
  const digest = await generateSignalsDigest(inv, all.slice(0, MAX_DIGEST_SIGNALS));
  if (digest) {
    db.update(investors)
      .set({ signalsDigest: digest, signalsDigestAt: nowIso() })
      .where(eq(investors.id, inv.id))
      .run();
  }
}

/** Replace any prior pending "Enrichment:" proposal for this investor (retry = supersede). */
function supersedePriorEnrichment(investorId: number): void {
  const pending = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, "investors.update"), eq(agentActions.status, "pending")))
    .all();
  for (const row of pending) {
    if (!row.summary.startsWith(ENRICHMENT_SUMMARY_PREFIX)) continue;
    try {
      if ((JSON.parse(row.payload) as { id?: number }).id === investorId) rejectProposal(row.id);
    } catch {
      /* ignore unparseable rows */
    }
  }
}

/**
 * Enrich one investor: research (Exa) → signals → optional Claude synthesis +
 * digest → reviewable enrichment proposal → best-effort logo. Returns a short
 * human summary of what happened. Requires EXA_API_KEY (caller gates); `useAi`
 * toggles the Claude steps (caller passes hasAnthropicKey()).
 */
export async function enrichInvestor(inv: Investor, useAi: boolean): Promise<string> {
  const { research, sources: fundSources } = await researchFund(inv);
  const { people, sources: peopleSources } = await researchPeople(inv);

  let added = 0;
  try {
    added = await refreshSignals(inv);
  } catch (err) {
    console.warn(`  signals failed: ${err instanceof Error ? err.message : err}`);
  }

  let ai: AiSynthesis = {};
  if (useAi) {
    const signals = db.select().from(investorSignals).where(eq(investorSignals.investorId, inv.id)).all();
    try {
      ai = await synthesizeFit(inv, research, people, signals);
    } catch {
      ai = {}; // research-only patch still lands
    }
    try {
      await refreshDigest(inv);
    } catch (err) {
      console.warn(`  digest failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  const patch = buildEnrichmentPatch(inv, research, people, ai);
  const keys = Object.keys(patch);
  let proposalId: number | null = null;
  if (keys.length > 0) {
    supersedePriorEnrichment(inv.id);
    const sources = Array.from(
      new Set([...fundSources, ...peopleSources].filter((s) => /^https?:\/\//.test(s))),
    ).slice(0, 12);
    proposalId = createProposal({
      kind: "investors.update",
      summary: `${ENRICHMENT_SUMMARY_PREFIX} ${inv.name} (${keys.length} field${keys.length === 1 ? "" : "s"})`,
      payload: { id: inv.id, patch, sources },
    });
  }

  // Backfill the logo mark if missing (best-effort, never blocks).
  let logo = false;
  if (!inv.logo) {
    try {
      const result = await fetchAndCacheInvestorLogo(inv);
      if (result) {
        db.update(investors).set({ logo: result.path, updatedAt: nowIso() }).where(eq(investors.id, inv.id)).run();
        logo = true;
      }
    } catch {
      /* monogram fallback */
    }
  }

  return `proposal ${proposalId ? `#${proposalId} (${keys.length} fields)` : "none"}, +${added} signals${logo ? ", logo" : ""}`;
}
