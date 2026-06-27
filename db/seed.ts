import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { db } from "./index";
import { investors, roundSources, type NewInvestor, type NewRoundSource } from "./schema";

/**
 * Seed the local database from the bundled JSON snapshots. The repo ships a
 * generic public sample (`*.seed.json`); a gitignored `*.local.json` override
 * is preferred when present (so we can re-seed our own real list locally).
 * Idempotent: clears both tables, then inserts.
 *
 *   pnpm db:seed
 */
function load<T>(file: string): T {
  const local = file.replace(/\.seed\.json$/, ".local.json");
  const path = existsSync(join(__dirname, local)) ? local : file;
  return JSON.parse(readFileSync(join(__dirname, path), "utf8")) as T;
}

function seed() {
  const investorRows = load<NewInvestor[]>("investors.seed.json");
  const sourceRows = load<NewRoundSource[]>("round-sources.seed.json");

  db.delete(investors).run();
  db.delete(roundSources).run();

  db.insert(investors).values(investorRows).run();
  db.insert(roundSources).values(sourceRows).run();

  console.log(
    `Seeded ${investorRows.length} investors and ${sourceRows.length} round sources into local.db`,
  );
}

seed();
