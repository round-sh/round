/**
 * Merge the curated seed list (db/investors.seed.json, or a gitignored
 * db/investors.local.json override) into the live workspace DB, which already
 * holds the Exa webset import. Matches rows by normalized name; merges fields
 * into matches and inserts the rest.
 *
 * Field rules on a match:
 *   - seed wins:      tier, fit, whyFit, warmPath, rank (curated judgment)
 *   - existing wins:  status, linkedin, website, fundVintage, logo,
 *                     lastContactAt, nextActionDueAt (live pipeline state)
 *   - seed-if-set:    contact, hq, stage, checkSize, leadsRound,
 *                     leadCandidate, notableBets, nextAction
 *   - notes:          concatenated
 *
 * Usage:
 *   ROUND_WORKSPACE=... pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/merge-seed-investors.ts [--write]
 *
 * Dry-run by default: prints MERGE/INSERT/NEAR-MISS lines and exits.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { investors, type Investor, type NewInvestor } from "../../db/schema";
import { writeInvestorProfile } from "../../lib/markdown/sync";
import { backupDb, editDistance, nameKey } from "./lib";

// Names the normalizer can't equate on its own (seed name → live DB name).
const ALIASES: Record<string, string> = {
  "essence vc": "essence venture capital",
};

// Seed rows that must NOT merge into a same-key live row (e.g. a fund vs its GP
// tracked separately as an angel).
const NEVER_MERGE = new Set(["Basis Set Ventures"]);

const write = process.argv.includes("--write");

const seedPath = join(process.cwd(), "db", "investors.seed.json");
const seedRows = JSON.parse(readFileSync(seedPath, "utf8")) as NewInvestor[];
const existing = db.select().from(investors).all();

const byKey = new Map<string, Investor>();
for (const inv of existing) byKey.set(nameKey(inv.name), inv);

function findMatch(seedName: string): Investor | undefined {
  if (NEVER_MERGE.has(seedName)) return undefined;
  const key = nameKey(seedName);
  const aliased = ALIASES[key];
  return byKey.get(key) ?? (aliased ? byKey.get(nameKey(aliased)) : undefined);
}

/** Bare domains in the seed ("boldstart.vc") become real URLs on insert. */
function normalizeLink(link: string | null | undefined): string | null {
  if (!link) return null;
  return /^https?:\/\//.test(link) ? link : `https://${link}`;
}

const SEED_WINS = ["tier", "fit", "whyFit", "warmPath", "rank"] as const;
const SEED_IF_SET = [
  "contact",
  "hq",
  "stage",
  "checkSize",
  "leadsRound",
  "leadCandidate",
  "notableBets",
  "nextAction",
] as const;

type Patch = Partial<Record<keyof Investor, unknown>>;

const merges: Array<{ id: number; name: string; patch: Patch }> = [];
const inserts: NewInvestor[] = [];

for (const seed of seedRows) {
  const match = findMatch(seed.name);
  if (match) {
    const patch: Patch = {};
    for (const f of SEED_WINS) {
      if (seed[f] != null && seed[f] !== match[f]) patch[f] = seed[f];
    }
    for (const f of SEED_IF_SET) {
      if (seed[f] != null && seed[f] !== match[f]) patch[f] = seed[f];
    }
    if (!match.link && seed.link) patch.link = normalizeLink(seed.link);
    if (seed.notes) {
      patch.notes = match.notes ? `${match.notes}\n${seed.notes}` : seed.notes;
    }
    const note = "Merged from curated seed list.";
    patch.notes = patch.notes ? `${patch.notes}\n${note}` : match.notes ? `${match.notes}\n${note}` : note;
    merges.push({ id: match.id, name: `${seed.name} → ${match.name} (id ${match.id})`, patch });
  } else {
    inserts.push({ ...seed, link: normalizeLink(seed.link) });
  }
}

// Near-miss report: unmatched seed names whose key is close to a live key.
for (const ins of inserts) {
  const k = nameKey(ins.name);
  for (const [liveKey, live] of byKey) {
    const d = editDistance(k, liveKey);
    if (d > 0 && d <= 2) {
      console.log(`NEAR-MISS  "${ins.name}" ~ "${live.name}" (id ${live.id}, distance ${d}) — inserting anyway; add to ALIASES to merge`);
    }
  }
}

for (const m of merges) {
  console.log(`MERGE   ${m.name}: ${Object.keys(m.patch).join(", ")}`);
}
for (const ins of inserts) {
  console.log(`INSERT  ${ins.name} (tier ${ins.tier ?? "—"}, fit ${ins.fit ?? "—"})`);
}
console.log(`\n${merges.length} merges, ${inserts.length} inserts → ${existing.length + inserts.length} total rows.`);

if (!write) {
  console.log("\nDry run. Re-run with --write to apply.");
  process.exit(0);
}

backupDb();

const touched: number[] = [];
db.transaction((tx) => {
  for (const m of merges) {
    tx.update(investors)
      .set({ ...(m.patch as Record<string, unknown>), updatedAt: new Date().toISOString() })
      .where(eq(investors.id, m.id))
      .run();
    touched.push(m.id);
  }
  for (const ins of inserts) {
    const res = tx.insert(investors).values(ins).run();
    touched.push(Number(res.lastInsertRowid));
  }

  // Cross-reference the Basis Set fund row and Lan Xuezhao's angel row.
  const lan = tx.select().from(investors).all().find((r) => nameKey(r.name) === nameKey("Lan Xuezhao"));
  const basis = tx.select().from(investors).all().find((r) => r.name === "Basis Set Ventures");
  if (lan && basis) {
    const lanNote = `GP of Basis Set Ventures — fund tracked separately (id ${basis.id}).`;
    const basisNote = `GP Lan Xuezhao also tracked as angel (id ${lan.id}).`;
    tx.update(investors)
      .set({ notes: lan.notes ? `${lan.notes}\n${lanNote}` : lanNote })
      .where(eq(investors.id, lan.id))
      .run();
    tx.update(investors)
      .set({ notes: basis.notes ? `${basis.notes}\n${basisNote}` : basisNote })
      .where(eq(investors.id, basis.id))
      .run();
  }
});

// Resync markdown mirrors for every touched row.
const all = db.select().from(investors).all();
let mirrored = 0;
for (const inv of all) {
  if (!touched.includes(inv.id)) continue;
  try {
    writeInvestorProfile(inv);
    mirrored++;
  } catch (err) {
    console.warn(`could not mirror ${inv.name}: ${(err as Error).message}`);
  }
}
console.log(`Applied. Mirrored ${mirrored} touched profiles.`);
