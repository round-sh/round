import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard the shipped public seed against re-introducing private fundraising data.
 * The repo must only ever ship neutral, public fields — the curated scoring,
 * warm-paths, and tailored "why fit" notes live in a gitignored *.local.json.
 */
const seed = JSON.parse(readFileSync(join(__dirname, "investors.seed.json"), "utf8")) as Record<
  string,
  unknown
>[];

// Fields that encode private judgment — must never appear in the public seed.
const FORBIDDEN_FIELDS = ["fit", "tier", "rank", "whyFit", "warmPath", "talkingPoints", "notableBets"];

describe("public investors seed", () => {
  it("has rows, each with a name", () => {
    expect(seed.length).toBeGreaterThan(0);
    for (const row of seed) expect(typeof row.name).toBe("string");
  });

  it("contains no private/scoring fields", () => {
    for (const row of seed) {
      for (const f of FORBIDDEN_FIELDS) {
        expect(row, `row "${String(row.name)}" leaks field "${f}"`).not.toHaveProperty(f);
      }
    }
  });
});
