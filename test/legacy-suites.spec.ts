import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The legacy golden suites are assert-based tsx scripts (they throw on failure,
 * exit 0 on success). Rather than rewrite them, we run each as a subprocess so
 * `pnpm test` is one entry point. Only the pure (no network / no DB) suites are
 * listed here; logo + dedupe keep their own `pnpm test:logo` / ad-hoc scripts.
 */
const ROOT = process.cwd();
const TSX = join(ROOT, "node_modules", ".bin", "tsx");

const SUITES = [
  "lib/round/engine.test.ts",
  "lib/round/link.test.ts",
  "lib/round/revenue.test.ts",
  "lib/round/revenue-projection.test.ts",
  "lib/integrations/similarity.test.ts",
  "lib/workspace/file-kinds.test.ts",
];

describe("legacy golden suites", () => {
  it.each(SUITES)("%s passes", (file) => {
    const res = spawnSync(TSX, [file], { cwd: ROOT, encoding: "utf8" });
    if (res.status !== 0) {
      throw new Error(`${file} failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`);
    }
    expect(res.status).toBe(0);
  });
});
