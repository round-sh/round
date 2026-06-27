/**
 * Backfill Angel investor headshots: cache them into <workspace>/assets/logos/
 * and point investors.logo at them. Misses stay null — the UI renders a
 * monogram. Funds are out of scope here (their mark is the firm favicon, handled
 * by fetch-logos.ts). The actual fetch lives in lib/investors/logo.ts so the app
 * and these scripts source marks the same way.
 *
 * Usage:
 *   ROUND_WORKSPACE=... pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/fetch-avatars.ts [--write] [--force]
 */

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { investors } from "../../db/schema";
import {
  fetchAndCacheInvestorLogo,
  linkedinHandle,
  type LogoFetchMeta,
} from "../../lib/investors/logo";
import { requireWorkspaceRoot } from "../../lib/workspace/paths";

const write = process.argv.includes("--write");
const force = process.argv.includes("--force");

async function main() {
  requireWorkspaceRoot();

  const rows = db.select().from(investors).all();
  const targets = rows.filter(
    (r) =>
      r.type === "Angel" && (force || !r.logo) && (linkedinHandle(r.linkedin) || r.xHandle),
  );

  console.log(
    `${targets.length} angels with a LinkedIn profile or X handle${force ? "" : " and no avatar yet"}.`,
  );
  if (!write) {
    for (const r of targets) {
      console.log(`  ${r.name} → ${linkedinHandle(r.linkedin) ?? `x/${r.xHandle}`}`);
    }
    console.log("\nDry run. Re-run with --write to download.");
    return;
  }

  let hits = 0;
  let misses = 0;
  const meta: LogoFetchMeta = {};
  const queue = [...targets];
  // unavatar.io rate-limits per IP, so stay well under fetch-logos' concurrency.
  const workers = Array.from({ length: 3 }, async () => {
    for (;;) {
      const inv = queue.shift();
      if (!inv) return;
      const result = await fetchAndCacheInvestorLogo(inv, { mode: "avatar", meta });
      if (result) {
        db.update(investors)
          .set({ logo: result.path, updatedAt: new Date().toISOString() })
          .where(eq(investors.id, inv.id))
          .run();
        hits++;
        console.log(`HIT   ${inv.name} (${result.via})`);
      } else {
        misses++;
        console.log(`MISS  ${inv.name}`);
      }
    }
  });
  await Promise.all(workers);
  console.log(
    `\n${hits} avatars cached, ${misses} misses (monogram fallback), ${rows.length - targets.length} skipped.`,
  );
  if (meta.rateLimited) {
    console.log(
      "Hit unavatar.io's rate limit (~25 requests/day free) — some misses are retryable. Re-run tomorrow to pick them up.",
    );
  }
}

main();
