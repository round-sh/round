/**
 * Batch-enrich sparse / under-enriched investors — the headless equivalent of the
 * investors-table enrich stepper. Thin CLI wrapper over lib/enrichment/batch.ts
 * (the same core `round refresh` calls), so there's one enrichment implementation.
 *
 * For each target it reuses the exact same pipeline functions (no new logic):
 *   1. researchFund + researchPeople (Exa)        → fund/people metadata
 *   2. fetchInvestorSignals (Exa)                  → web signals (direct insert)
 *   3. generateSignalsDigest + synthesizeFit (Claude, if ANTHROPIC_API_KEY)
 *   4. buildEnrichmentPatch → createProposal       → reviewable investors.update
 *   5. fetchAndCacheInvestorLogo                   → mark (direct)
 *
 * Field enrichment lands as an "Enrichment:" proposal the founder approves
 * field-by-field; signals + logos write directly. Re-running resumes — rows
 * with a pending enrichment proposal are skipped (except explicit --ids).
 *
 * Dry-run by default (lists targets, no network). `--run` executes.
 *
 * Usage:
 *   ROUND_WORKSPACE=… pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/enrich-batch.ts [--run] [--new] [--ids 1,2,3] [--limit N]
 */

import { db } from "../../db/index";
import { investors } from "../../db/schema";
import { hasAnthropicKey } from "../../lib/ai/anthropic";
import { enrichInvestor, investorGaps, selectEnrichmentTargets } from "../../lib/enrichment/batch";
import { hasExaKey } from "../../lib/signals/exa";

const SPACING_MS = 600; // gentle pacing between investors (Exa rate limits)

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function parseIds(): number[] | null {
  const i = process.argv.indexOf("--ids");
  if (i === -1) return null;
  return (process.argv[i + 1] ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function parseLimit(): number | null {
  const i = process.argv.indexOf("--limit");
  if (i === -1) return null;
  const v = Number(process.argv[i + 1]);
  return Number.isInteger(v) && v > 0 ? v : null;
}

async function main() {
  const run = process.argv.includes("--run");
  const useAi = hasAnthropicKey();

  const rows = db.select().from(investors).all();
  const targets = selectEnrichmentTargets(rows, {
    ids: parseIds(),
    onlyNew: process.argv.includes("--new"),
    limit: parseLimit(),
  });

  if (targets.length === 0) {
    console.log("No matching investors to enrich.");
    process.exit(0);
  }

  console.log(`${targets.length} investor(s) to enrich${useAi ? "" : " (no ANTHROPIC_API_KEY — research-only, no synthesis/digest)"}:`);
  for (const inv of targets) {
    console.log(`  #${inv.id} ${inv.name} — missing: ${investorGaps(inv).join(", ") || "(forced)"}`);
  }

  if (!run) {
    console.log("\nDry run. Re-run with --run to fetch + queue enrichment proposals (signals/logos write directly).");
    process.exit(0);
  }

  if (!hasExaKey()) {
    console.error("EXA_API_KEY is not set — add it to .env.local to enrich.");
    process.exit(1);
  }

  let ok = 0;
  const failures: string[] = [];
  for (const [i, inv] of targets.entries()) {
    process.stdout.write(`\n[${i + 1}/${targets.length}] #${inv.id} ${inv.name} … `);
    try {
      const summary = await enrichInvestor(inv, useAi);
      console.log(summary);
      ok += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`FAILED: ${msg}`);
      failures.push(`#${inv.id} ${inv.name}: ${msg}`);
    }
    if (i < targets.length - 1) await sleep(SPACING_MS);
  }

  console.log(`\nDone. Enriched ${ok}/${targets.length}. ${failures.length} failed.`);
  if (failures.length) for (const f of failures) console.log(`  ${f}`);
  console.log("Review the Enrichment: proposals in Agent → Approvals (signals + logos are already live).");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
