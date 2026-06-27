import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import Database from "better-sqlite3";

import { requireWorkspaceRoot } from "./paths";

/**
 * Snapshot the workspace DB to `.round/backups/round-<stamp>.db` before a bulk
 * direct write (backfills, reconciles, the `round refresh` repair pass).
 * Checkpoints the WAL first so the copy is a complete, standalone file. Returns
 * the backup path. Lives in lib/ (not scripts/) so the CLI can depend on it.
 */
export function backupDb(): string {
  const root = requireWorkspaceRoot();
  const dbPath = join(root, "round.db");
  const sqlite = new Database(dbPath);
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  sqlite.close();

  const dir = join(root, ".round", "backups");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dest = join(dir, `round-${stamp}.db`);
  copyFileSync(dbPath, dest);
  console.log(`Backed up round.db → ${dest}`);
  return dest;
}
