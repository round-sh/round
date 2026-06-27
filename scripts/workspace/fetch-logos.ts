/**
 * Backfill investor logos (firm favicons): cache them into
 * <workspace>/assets/logos/ and point investors.logo at them. Misses stay null —
 * the UI renders a monogram. The actual fetch lives in lib/investors/logo.ts so
 * the app and these scripts source marks the same way.
 *
 * Usage:
 *   ROUND_WORKSPACE=... pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/fetch-logos.ts [--write] [--force]
 */

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { investors } from "../../db/schema";
import { domainOf, fetchAndCacheInvestorLogo } from "../../lib/investors/logo";
import { requireWorkspaceRoot } from "../../lib/workspace/paths";

const write = process.argv.includes("--write");
const force = process.argv.includes("--force");

async function main() {
  requireWorkspaceRoot();

  const rows = db.select().from(investors).all();
  const targets = rows.filter((r) => (force || !r.logo) && domainOf(r.website ?? r.link));

  console.log(`${targets.length} investors with a usable domain${force ? "" : " and no logo yet"}.`);
  if (!write) {
    for (const r of targets) console.log(`  ${r.name} → ${domainOf(r.website ?? r.link)}`);
    console.log("\nDry run. Re-run with --write to download.");
    return;
  }

  let hits = 0;
  let misses = 0;
  const queue = [...targets];
  const workers = Array.from({ length: 5 }, async () => {
    for (;;) {
      const inv = queue.shift();
      if (!inv) return;
      const result = await fetchAndCacheInvestorLogo(inv, { mode: "favicon" });
      if (result) {
        db.update(investors)
          .set({ logo: result.path, updatedAt: new Date().toISOString() })
          .where(eq(investors.id, inv.id))
          .run();
        hits++;
        console.log(`HIT   ${inv.name} (${result.via})`);
      } else {
        misses++;
        console.log(`MISS  ${inv.name} (${domainOf(inv.website ?? inv.link)})`);
      }
    }
  });
  await Promise.all(workers);
  console.log(
    `\n${hits} logos cached, ${misses} misses (monogram fallback), ${rows.length - targets.length} skipped.`,
  );
}

main();
