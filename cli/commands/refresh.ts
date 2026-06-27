/**
 * REFRESH orchestrator for the `round` CLI — one command to bring the workspace
 * current. Moved verbatim from cli/commands.ts. RELATIVE imports throughout
 * (tsx does not resolve the "@/" alias at runtime); note the extra `../` since
 * this file lives one level deeper than the old cli/commands.ts.
 */
import { db } from "../../db";
import { investors } from "../../db/schema";
import { listPendingProposals } from "../../lib/agent/proposals";
import { reconcileLastContact, reconcileMatcapIntros } from "../../lib/workspace/reconcile";
import { remirrorAllInvestors } from "../../lib/markdown/sync";
import { backupDb } from "../../lib/workspace/backup";

import { num, out, str } from "./io";
import type { Flags } from "./io";
import type { Command } from "./registry";
import { parseSinceDays, printSyncReport, printTwitterSyncReport } from "./sync";

/** Parse `--ids 1,2,3` into a positive-int list; null when absent. */
function parseIdsFlag(flags: Flags): number[] | null {
  const raw = str(flags.ids);
  if (!raw) return null;
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

/**
 * Bring the workspace current in one command: pull connectors, repair drifted
 * derived data, enrich stale/sparse investors, then rebuild the markdown mirror.
 * Dry-run by default (prints what each phase would do); `--run` executes. Each
 * phase skips cleanly when its API key is absent. Externally-sourced changes
 * (sync meetings, enrichment fields) stay PENDING proposals the founder approves
 * in-app — refresh never auto-applies; only the additive/derived reconciles and
 * the mirror write directly (behind a DB backup).
 */
async function refreshCmd(flags: Flags): Promise<number> {
  const run = Boolean(flags.run);
  const dryRun = !run;
  const sinceDays = parseSinceDays(flags);

  out(`round refresh — ${run ? "LIVE" : "dry run (pass --run to execute)"}`);
  out("");

  // 1. Sync connectors (each queues meeting/add proposals; skip if no key).
  if (!flags["skip-sync"]) {
    out("• Sync connectors");
    const [{ hasGranolaKey }, { hasCalcomKey }, { hasMatcapKey }, { hasTwitterKey }] = await Promise.all([
      import("../../lib/granola/client"),
      import("../../lib/calcom/client"),
      import("../../lib/matcap/client"),
      import("../../lib/twitter/client"),
    ]);
    let any = false;
    if (hasGranolaKey()) {
      const { syncGranola } = await import("../../lib/granola/sync");
      printSyncReport("Granola", await syncGranola({ sinceDays, dryRun }), dryRun);
      any = true;
    }
    if (hasCalcomKey()) {
      const { syncCalcom } = await import("../../lib/calcom/sync");
      printSyncReport("Cal.com", await syncCalcom({ sinceDays, dryRun }), dryRun);
      any = true;
    }
    if (hasMatcapKey()) {
      const { syncMatcap } = await import("../../lib/matcap/sync");
      printSyncReport("MatCap", await syncMatcap({ sinceDays, dryRun }), dryRun);
      any = true;
    }
    if (hasTwitterKey()) {
      const { syncTwitter } = await import("../../lib/twitter/sync");
      printTwitterSyncReport(await syncTwitter({ dryRun }), dryRun);
      any = true;
    }
    if (!any) out("  No connector keys set (GRANOLA / CALCOM / MATCAP / X) — skipped.");
    out("");
  }

  // 2. Reconcile derived data (direct writes — back up first when live).
  if (!flags["skip-reconcile"]) {
    out("• Reconcile derived data");
    if (run) backupDb();
    const intros = reconcileMatcapIntros({ dryRun });
    out(
      `  MatCap intros: ${dryRun ? "would log" : "logged"} ${intros.created}` +
        `, ${intros.alreadyLogged} already logged` +
        (intros.unresolved.length ? `, ${intros.unresolved.length} unresolved` : ""),
    );
    for (const u of intros.unresolved.slice(0, 5)) out(`      ! ${u}`);
    const lc = reconcileLastContact({ dryRun });
    out(`  lastContactAt: ${dryRun ? "would update" : "updated"} ${lc.updated}`);
    for (const c of lc.changes.slice(0, 5)) out(`      ${c}`);
    out("");
  }

  // 3. Enrich stale / sparse investors (Exa + optional Claude; queues proposals).
  if (!flags["skip-enrich"]) {
    out("• Enrich investors");
    const { hasExaKey } = await import("../../lib/signals/exa");
    if (!hasExaKey()) {
      out("  EXA_API_KEY not set — enrichment skipped.");
    } else {
      const { hasAnthropicKey } = await import("../../lib/ai/anthropic");
      const { enrichInvestor, investorGaps, selectEnrichmentTargets } = await import(
        "../../lib/enrichment/batch"
      );
      const useAi = hasAnthropicKey();
      const rows = db.select().from(investors).all();
      const targets = selectEnrichmentTargets(rows, { ids: parseIdsFlag(flags), limit: num(flags.limit) });
      if (targets.length === 0) {
        out("  Nothing sparse/stale to enrich (or all already queued).");
      } else if (dryRun) {
        out(`  ${targets.length} would be enriched${useAi ? "" : " (no ANTHROPIC_API_KEY — research-only)"}:`);
        for (const inv of targets) {
          out(`      #${inv.id} ${inv.name} — missing: ${investorGaps(inv).join(", ") || "(forced)"}`);
        }
      } else {
        out(`  Enriching ${targets.length}${useAi ? "" : " (research-only — no ANTHROPIC_API_KEY)"} …`);
        let ok = 0;
        for (const inv of targets) {
          try {
            out(`      #${inv.id} ${inv.name}: ${await enrichInvestor(inv, useAi)}`);
            ok += 1;
          } catch (err) {
            out(`      #${inv.id} ${inv.name}: FAILED ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        out(`  Enriched ${ok}/${targets.length}.`);
      }
    }
    out("");
  }

  // 4. Remirror markdown after the direct writes (only meaningful when live).
  if (run && !flags["skip-mirror"]) {
    const { written, total } = remirrorAllInvestors();
    out(`• Remirror — ${written}/${total} investor profiles rebuilt.`);
    out("");
  }

  if (dryRun) {
    out("Dry run complete — nothing written. Re-run with --run to execute.");
  } else {
    out(`Refresh complete. ${listPendingProposals().length} proposal(s) pending review in Agent → Approvals.`);
  }
  return 0;
}

export const refreshCommands: Command[] = [
  { key: "refresh", run: ({ flags }) => refreshCmd(flags) },
];
