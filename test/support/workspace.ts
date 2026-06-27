import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { scenarios } from "@/db/schema";
import { baseScenario } from "@/lib/round/fixtures";
import { serializeScenario } from "@/lib/round/serialize";

/**
 * Shared test harness for specs that exercise real db behavior. Points the
 * workspace-resolving db Proxy (db/index.ts) at a fresh temp `round.db` — opened
 * and migrated on first access — so a spec gets an isolated, schema-current
 * SQLite file. Call {@link initTestWorkspace} inside `beforeAll` BEFORE any db
 * access; the Proxy reads ROUND_WORKSPACE lazily on first query.
 *
 * Specs that import a server action must also stub next/cache at the top of the
 * file (revalidatePath throws outside a request context):
 *
 *   vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
 */
export function initTestWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "round-test-"));
  process.env.ROUND_WORKSPACE = dir;
  return dir;
}

// The db Proxy is generic; these helpers only need "can delete/insert a table",
// so the params are typed structurally with `never` in contravariant position
// (the real db is assignable without a cast at the call sites).
type Deletable = { delete: (t: never) => { run: () => unknown } };
type Insertable = { insert: (t: never) => { values: (v: never) => { run: () => unknown } } };

/** Delete every row from the given tables — call in `beforeEach` for a clean slate. */
export function clearTables(db: Deletable, tables: unknown[]): void {
  for (const t of tables) db.delete(t as never).run();
}

/** Insert the Base scenario as the active (default) scenario. */
export function seedBaseScenario(db: Insertable): void {
  db.insert(scenarios as never)
    .values({ name: "Base", isDefault: true, data: serializeScenario(baseScenario) } as never)
    .run();
}
