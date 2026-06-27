/**
 * Apply a bulk enrichment file (produced by the research workflow) to the
 * workspace DB, then recompute rank and resync every markdown mirror.
 *
 * Input JSON: Array<{ id: number, patch: Partial<Investor> }>. Unknown
 * top-level keys per row (confidence, sources) are ignored.
 *
 * Usage:
 *   ROUND_WORKSPACE=... pnpm exec tsx --env-file=.env.local \
 *     scripts/workspace/apply-enrichment.ts --input <file.json> [--write]
 *
 * Dry-run by default: prints per-row field diffs and the would-be top of the
 * new ranking.
 */

import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { investors, type Investor } from "../../db/schema";
import { writeInvestorProfile } from "../../lib/markdown/sync";
import { backupDb } from "./lib";

const PATCH_KEYS = new Set([
  "tier",
  "fit",
  "warmPath",
  "whyFit",
  "contact",
  "website",
  "linkedin",
  "checkSize",
  "fundVintage",
  "notableBets",
  "hq",
  "stage",
  "leadsRound",
  "leadCandidate",
  "talkingPoints",
  "notes",
  "type",
  "link",
]);

const write = process.argv.includes("--write");
const inputIdx = process.argv.indexOf("--input");
const inputPath = inputIdx >= 0 ? process.argv[inputIdx + 1] : null;
if (!inputPath) {
  console.error("Missing --input <file.json>");
  process.exit(1);
}

type Row = { id: number; patch: Record<string, unknown> };
const rows = JSON.parse(readFileSync(inputPath, "utf8")) as Row[];

const existing = db.select().from(investors).all();
const byId = new Map(existing.map((r) => [r.id, r]));

// ---- Validate everything before touching anything --------------------------
const errors: string[] = [];
for (const row of rows) {
  const cur = byId.get(row.id);
  if (!cur) {
    errors.push(`id ${row.id}: no such investor`);
    continue;
  }
  for (const [k, v] of Object.entries(row.patch)) {
    if (!PATCH_KEYS.has(k)) errors.push(`id ${row.id} (${cur.name}): key "${k}" not allowed`);
    if (v != null && typeof v !== "string" && typeof v !== "number")
      errors.push(`id ${row.id} (${cur.name}): "${k}" must be a string/number`);
  }
  const { tier, fit, website, linkedin } = row.patch as Record<string, unknown>;
  if (tier != null && !["A", "B", "C"].includes(tier as string))
    errors.push(`id ${row.id} (${cur.name}): tier "${tier}" not in A/B/C`);
  if (fit != null && (!Number.isInteger(fit) || (fit as number) < 1 || (fit as number) > 10))
    errors.push(`id ${row.id} (${cur.name}): fit ${fit} not an integer 1–10`);
  for (const [k, u] of [["website", website], ["linkedin", linkedin]] as const) {
    if (u != null && !/^https?:\/\//.test(u as string))
      errors.push(`id ${row.id} (${cur.name}): ${k} "${u}" is not an http(s) URL`);
  }
  if ("rank" in row.patch) errors.push(`id ${row.id} (${cur.name}): rank is computed, not patchable`);
}
if (errors.length) {
  console.error(`Validation failed (${errors.length}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

// ---- Diff report ------------------------------------------------------------
let changes = 0;
for (const row of rows) {
  const cur = byId.get(row.id)!;
  const diffs = Object.entries(row.patch).filter(([k, v]) => v != null && cur[k as keyof Investor] !== v);
  if (!diffs.length) continue;
  console.log(`id ${row.id}  ${cur.name}`);
  for (const [k, v] of diffs) {
    const before = cur[k as keyof Investor];
    const fmt = (x: unknown) => (x == null ? "∅" : String(x).length > 60 ? `${String(x).slice(0, 60)}…` : String(x));
    console.log(`    ${k}: ${fmt(before)} → ${fmt(v)}`);
    changes++;
  }
}

// ---- Rank preview ------------------------------------------------------------
const TIER_ORDER: Record<string, number> = { A: 0, B: 1, C: 2 };
function rankSort(a: Pick<Investor, "tier" | "fit" | "name">, b: Pick<Investor, "tier" | "fit" | "name">): number {
  const t = (TIER_ORDER[a.tier ?? ""] ?? 3) - (TIER_ORDER[b.tier ?? ""] ?? 3);
  if (t !== 0) return t;
  const f = (b.fit ?? -1) - (a.fit ?? -1);
  if (f !== 0) return f;
  return a.name.localeCompare(b.name);
}

const patchById = new Map(rows.map((r) => [r.id, r.patch]));
const projected = existing.map((r) => ({ ...r, ...(patchById.get(r.id) ?? {}) }) as Investor);
projected.sort(rankSort);
console.log(`\n${changes} field changes across ${rows.length} rows. New top 15:`);
projected.slice(0, 15).forEach((r, i) => console.log(`  ${i + 1}. [${r.tier ?? "—"}/${r.fit ?? "—"}] ${r.name}`));

if (!write) {
  console.log("\nDry run. Re-run with --write to apply.");
  process.exit(0);
}

backupDb();

db.transaction((tx) => {
  const now = new Date().toISOString();
  for (const row of rows) {
    const patch = Object.fromEntries(Object.entries(row.patch).filter(([, v]) => v != null));
    if (!Object.keys(patch).length) continue;
    tx.update(investors).set({ ...patch, updatedAt: now }).where(eq(investors.id, row.id)).run();
  }
  // Recompute rank globally: tier A<B<C (untiered last), fit desc, name asc.
  const all = tx.select().from(investors).all();
  all.sort(rankSort);
  all.forEach((r, i) => {
    tx.update(investors).set({ rank: i + 1 }).where(eq(investors.id, r.id)).run();
  });
});

const all = db.select().from(investors).all();
let mirrored = 0;
for (const inv of all) {
  try {
    writeInvestorProfile(inv);
    mirrored++;
  } catch (err) {
    console.warn(`could not mirror ${inv.name}: ${(err as Error).message}`);
  }
}
console.log(`Applied ${rows.length} patches, reranked ${all.length} rows, mirrored ${mirrored} profiles.`);
