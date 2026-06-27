import { existsSync } from "node:fs";

import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import { migrationsDir, workspaceDbPath } from "../lib/workspace/paths";
import * as schema from "./schema";

type DB = BetterSQLite3Database<typeof schema>;

// One connection per workspace DB file, cached so switching workspaces at
// runtime (open a different folder) repoints queries without restarting the
// server. The path resolves to ${ROUND_WORKSPACE}/round.db when a workspace is
// active, else DATABASE_URL / local.db so `pnpm dev` works without one.
const connections = new Map<string, DB>();

function getDb(): DB {
  const file = workspaceDbPath();
  let conn = connections.get(file);
  if (!conn) {
    const sqlite = new Database(file);
    // Connection tuning for a local DB that grows over the life of a raise.
    // WAL + NORMAL is the standard durable-enough/fast combo for a single-app
    // SQLite file; the rest keep reads fast and avoid SQLITE_BUSY now that the
    // app, the PTY-hosted `round` CLI, and the agent can all touch the file.
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("synchronous = NORMAL"); // safe under WAL; big write speedup
    sqlite.pragma("busy_timeout = 5000"); // wait out a concurrent writer, don't throw
    sqlite.pragma("cache_size = -16000"); // 16MB page cache (negative = KiB)
    sqlite.pragma("temp_store = MEMORY"); // ORDER BY / temp b-trees in RAM
    sqlite.pragma("mmap_size = 268435456"); // 256MB memory-mapped reads
    conn = drizzle(sqlite, { schema });
    // Bring the DB up to the current schema on open, not just on create — so a
    // workspace (or local.db) made before a migration still works. Idempotent;
    // drizzle tracks applied migrations. Best-effort if the folder is missing.
    const dir = migrationsDir();
    if (existsSync(dir)) {
      try {
        migrate(conn, { migrationsFolder: dir });
      } catch {
        /* already migrated, or a partial state we shouldn't crash the app over */
      }
    }
    connections.set(file, conn);
  }
  return conn;
}

// Forwards every access to the live connection for the active workspace, so
// existing `import { db } from "@/db"` call sites need no changes.
export const db = new Proxy({} as DB, {
  get(_target, prop, receiver) {
    const real = getDb() as unknown as Record<string | symbol, unknown>;
    const value = Reflect.get(real, prop, receiver);
    return typeof value === "function" ? value.bind(real) : value;
  },
}) as DB;

export { schema };
