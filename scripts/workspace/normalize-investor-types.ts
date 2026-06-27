/**
 * One-time cleanup of the free-text `investors.type` column so the CRM's
 * "All types" filter is a short canonical list instead of one entry per
 * "Angel (Vercel CEO)" / "Fund (Regional)" variant.
 *
 * For each investor:
 *   - normalize `type` via the shared vocabulary (strips parentheticals,
 *     resolves aliases — see lib/crm/investor-types.ts)
 *   - when an individual angel's type carried a descriptor ("Angel (Vercel CEO)")
 *     and `about` is empty, rescue that descriptor into `about` rather than lose it
 *   - fill a blank type by inferring from the name (an "…Angel…" → Angel, else Fund)
 *
 * Then re-mirror every changed row's markdown frontmatter so the .md files match.
 *
 * Usage (dry-run prints the plan and exits):
 *   ROUND_WORKSPACE=$(pwd)/workspaces/<your-workspace> pnpm exec tsx \
 *     scripts/workspace/normalize-investor-types.ts [--write]
 */

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { investors } from "../../db/schema";
import {
  investorTypeDescriptor,
  normalizeInvestorType,
} from "../../lib/crm/investor-types";
import { writeInvestorProfile } from "../../lib/markdown/sync";
import { backupDb } from "./lib";

const write = process.argv.includes("--write");

/** Best-guess type for a row that has none, from its name. */
function inferType(name: string): string {
  return /\bangel\b/i.test(name) ? "Angel" : "Fund";
}

const rows = db.select().from(investors).all();

type Change = {
  id: number;
  name: string;
  fromType: string | null;
  toType: string;
  aboutAdded: string | null;
};

const changes: Change[] = [];

for (const inv of rows) {
  const raw = inv.type;
  const toType = raw?.trim() ? normalizeInvestorType(raw) : inferType(inv.name);
  if (!toType) continue;

  // Rescue an individual angel's descriptor into `about` when it's empty.
  let aboutAdded: string | null = null;
  if (toType === "Angel" && !inv.about?.trim()) {
    const descriptor = investorTypeDescriptor(raw);
    if (descriptor) aboutAdded = descriptor;
  }

  const typeChanged = toType !== raw;
  if (!typeChanged && !aboutAdded) continue;

  changes.push({ id: inv.id, name: inv.name, fromType: raw ?? null, toType, aboutAdded });
}

if (changes.length === 0) {
  console.log("Nothing to change — types already canonical.");
  process.exit(0);
}

console.log(`${changes.length} investor(s) to update:\n`);
for (const c of changes) {
  const from = c.fromType === null ? "(blank)" : `"${c.fromType}"`;
  const about = c.aboutAdded ? `  +about="${c.aboutAdded}"` : "";
  console.log(`  #${c.id} ${c.name}: ${from} → "${c.toType}"${about}`);
}

if (!write) {
  console.log(`\nDry run. Re-run with --write to apply.`);
  process.exit(0);
}

backupDb();

for (const c of changes) {
  const patch: { type: string; about?: string } = { type: c.toType };
  if (c.aboutAdded) patch.about = c.aboutAdded;
  db.update(investors).set(patch).where(eq(investors.id, c.id)).run();
  const fresh = db.select().from(investors).where(eq(investors.id, c.id)).get();
  if (fresh) writeInvestorProfile(fresh);
}

console.log(`\nApplied ${changes.length} update(s) and re-mirrored markdown.`);
