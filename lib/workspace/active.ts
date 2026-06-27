import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Tracks which workspace folder is currently open. The pointer lives in an
 * app-level config dir (NOT inside any workspace) so the app remembers the last
 * workspace across launches and can switch between them without restarting.
 *
 * Resolution precedence (see paths.ts): ROUND_WORKSPACE env > this pointer file.
 * The desktop shell sets ROUND_CONFIG_DIR to its userData dir; dev falls back to
 * ~/.round.
 */
const POINTER_FILE = "active-workspace.json";

/** App-level config dir (NOT inside any workspace): holds active-workspace.json,
 * branding.json, keys.json. The desktop shell sets ROUND_CONFIG_DIR to its
 * userData dir; dev falls back to ~/.round. Shared by branding + keys stores. */
export function appConfigDir(): string {
  return process.env.ROUND_CONFIG_DIR?.trim() || join(homedir(), ".round");
}

function pointerPath(): string {
  return join(appConfigDir(), POINTER_FILE);
}

// The DB Proxy resolves the active workspace on every `db.*` access, so an
// uncached readFileSync+JSON.parse here ran once per query. The pointer only
// changes when the founder switches workspaces (write/clear below), so cache the
// read and invalidate explicitly. `undefined` = not yet read this process.
let cached: string | null | undefined;

function loadActiveWorkspace(): string | null {
  try {
    const raw = readFileSync(pointerPath(), "utf8");
    const parsed = JSON.parse(raw) as { path?: string };
    const path = parsed.path?.trim();
    return path && existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

export function readActiveWorkspace(): string | null {
  if (cached === undefined) cached = loadActiveWorkspace();
  return cached;
}

export function writeActiveWorkspace(path: string): void {
  mkdirSync(appConfigDir(), { recursive: true });
  writeFileSync(pointerPath(), JSON.stringify({ path }, null, 2));
  cached = undefined; // re-resolve on next access so the switch takes effect
}

export function clearActiveWorkspace(): void {
  try {
    rmSync(pointerPath());
  } catch {
    /* already gone */
  }
  cached = undefined;
}
