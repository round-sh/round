import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Make `round` resolvable on the in-app terminal's PATH so the Claude Code
 * PreToolUse hook command (`round hook pretooluse`) runs. The root package's
 * `bin` isn't self-linked into node_modules/.bin, so we drop a tiny launcher
 * there that execs the CLI via the repo's bundled `tsx`, and return the dir to
 * prepend to PATH.
 *
 * Returns null when unavailable (Windows, or a packaged/read-only tree without
 * tsx) — the terminal still works; agent edits just aren't gated there yet.
 */
export function ensureRoundOnPath(): string | null {
  if (process.platform === "win32") return null;
  const repoRoot = process.cwd();
  const binDir = join(repoRoot, "node_modules", ".bin");
  const tsx = join(binDir, "tsx");
  const cli = join(repoRoot, "cli", "round.ts");
  if (!existsSync(tsx) || !existsSync(cli)) return null;
  const shim = join(binDir, "round");
  try {
    if (!existsSync(shim)) {
      writeFileSync(shim, `#!/bin/sh\nexec "${tsx}" "${cli}" "$@"\n`);
      chmodSync(shim, 0o755);
    }
    return binDir;
  } catch {
    return null;
  }
}
