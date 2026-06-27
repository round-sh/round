/**
 * Sweep the live investors table for duplicate rows and HARD-merge each cluster:
 * pick a survivor, fold the losers' fields into it, repoint every foreign key
 * (meetings / tasks / outreach_drafts / objections / investor_signals) to the
 * survivor, then delete the loser rows and their orphaned markdown profiles.
 *
 * Duplicates are found by fuzzy name similarity (lib/integrations/similarity —
 * the same helper that flags MatCap add-time near-dups), corroborated by a
 * shared non-freemail email domain in the `contact` field. Detection + merge
 * rules are the pure helpers in ./dedupe-lib (unit-tested separately).
 *
 * Founder-run, NOT an agent path (the agent may never delete records). Dry-run
 * by default — prints the merge plan; `--write` backs up the DB first, then
 * applies in one transaction.
 *
 * Usage:
 *   ROUND_WORKSPACE=… pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/dedupe-investors.ts [--write] [--min 0.85]
 */

import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import {
  investors,
  meetings,
  objections,
  outreachDrafts,
  investorSignals,
  tasks,
  type Investor,
} from "../../db/schema";
import { nameSimilarity } from "../../lib/integrations/similarity";
import { writeInvestorProfile } from "../../lib/markdown/sync";
import { commitWorkspace } from "../../lib/workspace/git";
import { requireWorkspaceRoot, slugify, ws } from "../../lib/workspace/paths";
import {
  DEFAULT_MIN_SIM,
  findClusters,
  pickSurvivor,
  reconcile,
  ZERO_ACTIVITY,
  type Activity,
} from "./dedupe-lib";
import { backupDb } from "./lib";

function parseMin(): number {
  const i = process.argv.indexOf("--min");
  if (i === -1) return DEFAULT_MIN_SIM;
  const v = Number(process.argv[i + 1]);
  if (!Number.isFinite(v) || v <= 0 || v > 1) {
    throw new Error(`--min expects a 0–1 ratio (got "${process.argv[i + 1]}")`);
  }
  return v;
}

function countByInvestor(rows: { investorId: number | null }[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of rows) if (r.investorId != null) m.set(r.investorId, (m.get(r.investorId) ?? 0) + 1);
  return m;
}

async function main() {
  const write = process.argv.includes("--write");
  const minSim = parseMin();
  const today = new Date().toISOString().slice(0, 10);

  const rows = db.select().from(investors).all();

  // Per-investor FK activity, for survivor selection.
  const mCount = countByInvestor(db.select({ investorId: meetings.investorId }).from(meetings).all());
  const tCount = countByInvestor(db.select({ investorId: tasks.investorId }).from(tasks).all());
  const dCount = countByInvestor(db.select({ investorId: outreachDrafts.investorId }).from(outreachDrafts).all());
  const oCount = countByInvestor(db.select({ investorId: objections.investorId }).from(objections).all());
  const sCount = countByInvestor(db.select({ investorId: investorSignals.investorId }).from(investorSignals).all());
  const activityById = new Map<number, Activity>(
    rows.map((r) => [
      r.id,
      {
        meetings: mCount.get(r.id) ?? 0,
        tasks: tCount.get(r.id) ?? 0,
        drafts: dCount.get(r.id) ?? 0,
        objections: oCount.get(r.id) ?? 0,
        signals: sCount.get(r.id) ?? 0,
      },
    ]),
  );

  const clusters = findClusters(rows, minSim);
  if (clusters.length === 0) {
    console.log(`No duplicate clusters found among ${rows.length} investors (min similarity ${minSim}).`);
    process.exit(0);
  }

  type Plan = { survivor: Investor; losers: Investor[]; patch: Partial<Investor> };
  const plans: Plan[] = clusters.map((cluster) => {
    const { survivor, losers } = pickSurvivor(cluster, activityById);
    return { survivor, losers, patch: reconcile(survivor, losers, today) };
  });

  for (const { survivor, losers, patch } of plans) {
    console.log(`\nMERGE → keep #${survivor.id} "${survivor.name}" (status ${survivor.status})`);
    for (const l of losers) {
      const act = activityById.get(l.id) ?? ZERO_ACTIVITY;
      const sim = Math.round(nameSimilarity(survivor.name, l.name) * 100);
      console.log(
        `  ← drop #${l.id} "${l.name}" (${sim}% name) — repoint ${act.meetings}m/${act.tasks}t/${act.drafts}d/${act.objections}o/${act.signals}s`,
      );
    }
    const changed = Object.keys(patch).filter((k) => k !== "notes");
    console.log(`  survivor fields updated: ${changed.length ? changed.join(", ") : "(none)"} (+ notes)`);
  }

  const totalLosers = plans.reduce((n, p) => n + p.losers.length, 0);
  console.log(`\n${plans.length} cluster(s), ${totalLosers} row(s) to merge away → ${rows.length - totalLosers} total after.`);

  if (!write) {
    console.log("\nDry run. Review the clusters above, then re-run with --write to apply (the DB is backed up first).");
    console.log("False positive? Raise the bar with --min 0.9, or add the pair to NEVER_MERGE in dedupe-lib.ts.");
    process.exit(0);
  }

  backupDb();

  const touched: number[] = [];
  const deletedSlugs: { loserSlug: string; survivorSlug: string }[] = [];
  let signalCollisions = 0;

  db.transaction((tx) => {
    for (const { survivor, losers, patch } of plans) {
      const survivorUrls = new Set(
        tx
          .select({ url: investorSignals.url })
          .from(investorSignals)
          .where(eq(investorSignals.investorId, survivor.id))
          .all()
          .map((r) => r.url)
          .filter(Boolean) as string[],
      );

      for (const loser of losers) {
        // investor_signals has a unique (investorId, url): drop loser rows whose
        // url the survivor already has, repoint the rest.
        for (const sig of tx.select().from(investorSignals).where(eq(investorSignals.investorId, loser.id)).all()) {
          if (sig.url && survivorUrls.has(sig.url)) {
            tx.delete(investorSignals).where(eq(investorSignals.id, sig.id)).run();
            signalCollisions += 1;
          } else {
            tx.update(investorSignals).set({ investorId: survivor.id }).where(eq(investorSignals.id, sig.id)).run();
            if (sig.url) survivorUrls.add(sig.url);
          }
        }
        // No-collision FKs: a straight repoint. (meetings' (source,externalId) is
        // globally unique, so repointing investorId can never collide.)
        tx.update(meetings).set({ investorId: survivor.id }).where(eq(meetings.investorId, loser.id)).run();
        tx.update(tasks).set({ investorId: survivor.id }).where(eq(tasks.investorId, loser.id)).run();
        tx.update(outreachDrafts).set({ investorId: survivor.id }).where(eq(outreachDrafts.investorId, loser.id)).run();
        tx.update(objections).set({ investorId: survivor.id }).where(eq(objections.investorId, loser.id)).run();

        tx.delete(investors).where(eq(investors.id, loser.id)).run();
        deletedSlugs.push({ loserSlug: slugify(loser.name), survivorSlug: slugify(survivor.name) });
      }

      tx.update(investors)
        .set({ ...(patch as Record<string, unknown>), updatedAt: new Date().toISOString() })
        .where(eq(investors.id, survivor.id))
        .run();
      touched.push(survivor.id);
    }
  });

  // Remove orphaned loser markdown profiles (skip when it shares the survivor's
  // slug — the survivor re-mirror below would otherwise be deleted).
  let filesRemoved = 0;
  for (const { loserSlug, survivorSlug } of deletedSlugs) {
    if (loserSlug === survivorSlug) continue;
    const file = join(ws.investors(), `${loserSlug}.md`);
    if (existsSync(file)) {
      unlinkSync(file);
      filesRemoved += 1;
    }
  }

  // Re-mirror survivors from their merged rows.
  let mirrored = 0;
  for (const id of touched) {
    const inv = db.select().from(investors).where(eq(investors.id, id)).get();
    if (!inv) continue;
    try {
      writeInvestorProfile(inv);
      mirrored += 1;
    } catch (err) {
      console.warn(`could not mirror #${id}: ${(err as Error).message}`);
    }
  }

  const root = requireWorkspaceRoot();
  await commitWorkspace(root, `Dedupe investors: merged ${totalLosers} duplicate(s) into ${plans.length} survivor(s)`);

  console.log(
    `\nApplied. Merged ${totalLosers} row(s), repointed FKs (${signalCollisions} duplicate signal(s) dropped), ` +
      `removed ${filesRemoved} orphaned profile(s), re-mirrored ${mirrored} survivor(s).`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
