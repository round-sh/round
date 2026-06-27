import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearBrandingCache, DEFAULT_BRANDING, getBranding, writeBranding } from "./branding";

/**
 * Branding resolution is a forker-facing seam: defaults, the runtime override
 * file, and the merge between them. We point ROUND_CONFIG_DIR at a throwaway temp
 * dir so the suite never reads or clobbers the developer's real ~/.round.
 */
describe("branding", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "round-branding-"));
    process.env.ROUND_CONFIG_DIR = dir;
    clearBrandingCache();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env.ROUND_CONFIG_DIR;
    clearBrandingCache();
  });

  it("returns upstream defaults when no override exists", () => {
    expect(getBranding()).toEqual(DEFAULT_BRANDING);
  });

  it("merges a partial override over the defaults", () => {
    writeFileSync(join(dir, "branding.json"), JSON.stringify({ appNameLong: "Acme Raise" }));
    clearBrandingCache();
    const b = getBranding();
    expect(b.appNameLong).toBe("Acme Raise");
    // Unset fields fall through to the defaults.
    expect(b.gitAuthorEmail).toBe(DEFAULT_BRANDING.gitAuthorEmail);
  });

  it("persists and re-reads a write", () => {
    writeBranding({ appNameLong: "Beta Fund", gitAuthorName: "Beta", gitAuthorEmail: "a@beta.dev" });
    clearBrandingCache();
    expect(getBranding().appNameLong).toBe("Beta Fund");
    expect(getBranding().gitAuthorName).toBe("Beta");
  });

  it("ignores a malformed override file (falls back to defaults)", () => {
    writeFileSync(join(dir, "branding.json"), "{ not valid json");
    clearBrandingCache();
    expect(getBranding().appNameLong).toBe(DEFAULT_BRANDING.appNameLong);
  });
});
