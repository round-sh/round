/**
 * In-app API-key store. Lets a founder paste keys in Settings → Connectors
 * instead of hand-editing .env.local. Keys persist to a gitignored app-level
 * file (`$ROUND_CONFIG_DIR/keys.json`, default ~/.round/keys.json) and are
 * merged into process.env at startup — but only for vars NOT already set, so an
 * explicit env var or .env.local always wins.
 *
 * Server/Node-only. Never send the secret values to the client; the UI reads
 * presence (configured?) via lib/integrations/status.ts, and writes through the
 * connectors server action.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { appConfigDir } from "../workspace/active";

/** Env vars a user can manage from the UI. Mirrors the connectors' `envVar`s. */
export const MANAGED_KEYS = [
  "ANTHROPIC_API_KEY",
  "EXA_API_KEY",
  "X_API_BEARER_TOKEN",
  "GRANOLA_API_KEY",
  "CALCOM_API_KEY",
  "MATCAP_API_KEY",
] as const;
export type ManagedKey = (typeof MANAGED_KEYS)[number];

function isManaged(name: string): name is ManagedKey {
  return (MANAGED_KEYS as readonly string[]).includes(name);
}

export function keysPath(): string {
  return join(appConfigDir(), "keys.json");
}

function readFile(): Record<string, string> {
  try {
    if (!existsSync(keysPath())) return {};
    const parsed = JSON.parse(readFileSync(keysPath(), "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * Inject stored keys into process.env for any var not already set (real env /
 * .env.local win). Call once at startup — instrumentation.ts (server) and
 * cli/round.ts (CLI).
 */
export function loadStoredKeys(): void {
  const stored = readFile();
  for (const name of MANAGED_KEYS) {
    const v = stored[name]?.trim();
    if (v && process.env[name] === undefined) process.env[name] = v;
  }
}

/**
 * Persist a managed key and apply it to the current process immediately so the
 * change takes effect without a restart. An empty value clears it.
 */
export function setStoredKey(name: string, value: string): void {
  if (!isManaged(name)) throw new Error(`Unknown key: ${name}`);
  const stored = readFile();
  const prev = stored[name];
  const v = value.trim();
  if (v) {
    stored[name] = v;
    process.env[name] = v;
  } else {
    delete stored[name];
    // Only unset the live value if it was the one we'd injected (don't clobber
    // a value coming from real env / .env.local). loadStoredKeys injects the
    // trimmed value, so compare against the trimmed stored value.
    if (process.env[name] === prev?.trim()) delete process.env[name];
  }
  mkdirSync(appConfigDir(), { recursive: true });
  writeFileSync(keysPath(), JSON.stringify(stored, null, 2));
}
