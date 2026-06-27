/**
 * Central branding identity — the one place a forker changes the product's
 * display name, OS bundle identity, git-commit author, and logo.
 *
 * Two layers:
 *   - `DEFAULT_BRANDING` — compile-time defaults (the upstream "round.sh"
 *     identity). Sophisticated forks edit these directly or, better, run
 *     `pnpm fork-setup` which also patches the build-time files that can't read
 *     config at runtime (package.json name/bin, electron-builder.yml).
 *   - `~/.round/branding.json` (or `$ROUND_CONFIG_DIR/branding.json`) — a
 *     runtime override written by the in-app Settings → Branding page. Merged
 *     over the defaults by `getBranding()`, so a founder can rebrand the running
 *     app (window title, metadata, logo) without touching code.
 *
 * Structural identifiers (the `round` CLI binary, the `.round/` config dir,
 * `round.db`) are deliberately NOT branding — they're the framework's stable
 * names and stay the same across forks.
 *
 * Server/Node-only (reads the filesystem). Client components must go through a
 * server action, never import this directly.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { appConfigDir } from "./workspace/active";

export type Branding = {
  /** Short, lowercase identifier (npm package / CLI flavor). */
  appName: string;
  /** Display name shown in the UI, window title, and metadata. */
  appNameLong: string;
  /** OS app / installer name (electron-builder productName). */
  productName: string;
  /** macOS/Windows bundle id (electron-builder appId). */
  bundleId: string;
  /** Author stamped on workspace git commits. */
  gitAuthorName: string;
  gitAuthorEmail: string;
  /** "org/repo" for links in docs and the UI. */
  githubRepo: string;
  /** One-line product description (HTML metadata, marketing copy). */
  tagline: string;
  /** Custom logo path/URL, or null to render the built-in mark. */
  logo: string | null;
};

export const DEFAULT_BRANDING: Branding = {
  appName: "round",
  appNameLong: "round.sh",
  productName: "round",
  bundleId: "sh.round.app",
  gitAuthorName: "round.sh",
  gitAuthorEmail: "agent@round.sh",
  githubRepo: "round-sh/round",
  tagline: "Local-first, agent-native operating system for an early-stage fundraise.",
  logo: null,
};

export function brandingPath(): string {
  return join(appConfigDir(), "branding.json");
}

let cached: Branding | undefined;

/** Resolved branding: defaults merged with the runtime override file. Cached
 * per process; call `clearBrandingCache()` after writing. */
export function getBranding(): Branding {
  if (cached) return cached;
  let overrides: Partial<Branding> = {};
  try {
    if (existsSync(brandingPath())) {
      overrides = JSON.parse(readFileSync(brandingPath(), "utf8")) as Partial<Branding>;
    }
  } catch {
    /* malformed/absent → fall back to defaults */
  }
  cached = { ...DEFAULT_BRANDING, ...overrides };
  return cached;
}

export function clearBrandingCache(): void {
  cached = undefined;
}

/** Persist a branding override (Settings → Branding). Only the editable fields
 * are written; the rest fall back to defaults via the merge in getBranding(). */
export function writeBranding(patch: Partial<Branding>): Branding {
  const next = { ...getBranding(), ...patch };
  mkdirSync(appConfigDir(), { recursive: true });
  writeFileSync(brandingPath(), JSON.stringify(next, null, 2));
  clearBrandingCache();
  return getBranding();
}
