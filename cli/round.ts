#!/usr/bin/env tsx
/**
 * `round` — the single safe interface to a round.sh workspace for both the founder
 * and a local Claude Code agent.
 *
 * READ commands apply immediately (they only print). WRITE commands go through
 * the approval queue: by default they `createProposal(...)` a pending action the
 * founder approves in the app; with `--yes` they create + apply in one step.
 * Destructive / external actions (delete, send, upload, network) are BLOCKED —
 * there is no command that performs them.
 *
 * tsx-run scripts do NOT resolve the "@/" path alias, so everything under cli/
 * uses RELATIVE imports. We must also resolve the active workspace BEFORE the
 * `db` Proxy is imported, so ROUND_WORKSPACE is set first (see resolveWorkspace).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadStoredKeys } from "../lib/integrations/keys";
import { readActiveWorkspace } from "../lib/workspace/active";

// Anchor migrations to the repo (cli/ -> ../drizzle) so migrate-on-open works
// even when `round` is invoked from inside a workspace folder (cwd != repo).
process.env.ROUND_MIGRATIONS_DIR ??= join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

// Load the repo's .env.local into the environment, filling only UNSET keys, so
// integration keys (GRANOLA_API_KEY, CALCOM_API_KEY, EXA_API_KEY) reach the CLI
// regardless of cwd — the `round` package script doesn't pass `--env-file`.
function loadDotEnvLocal(): void {
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local");
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return; // no .env.local — shell-exported vars still work
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnvLocal();
loadStoredKeys(); // merge in-app saved keys (~/.round/keys.json) for any var .env.local didn't set

// ─── workspace resolution (must run before importing ../db) ──────────────────

/** Walk up from `start` to the nearest ancestor dir containing round.db. */
function findWorkspaceUpwards(start: string): string | null {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, "round.db"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null; // hit the filesystem root
    dir = parent;
  }
}

/**
 * Resolve the active workspace and pin it into ROUND_WORKSPACE so the lazy `db`
 * Proxy opens the right round.db. Precedence: existing env > nearest ancestor
 * with a round.db > active-workspace pointer file. Returns the root, or null.
 */
function resolveWorkspace(): string | null {
  const fromEnv = process.env.ROUND_WORKSPACE?.trim();
  if (fromEnv) return fromEnv;

  const walked = findWorkspaceUpwards(process.cwd());
  if (walked) {
    process.env.ROUND_WORKSPACE = walked;
    return walked;
  }

  const pointer = readActiveWorkspace();
  if (pointer) {
    process.env.ROUND_WORKSPACE = pointer;
    return pointer;
  }
  return null;
}

// ─── tiny arg parser ─────────────────────────────────────────────────────────

type Parsed = { positionals: string[]; flags: Record<string, string | boolean> };

/**
 * Parse `--flag value`, `--flag=value`, and boolean `--flag` (when the next
 * token is another flag or absent). Everything else is a positional.
 */
function parseArgs(argv: string[]): Parsed {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[body] = next;
        i++;
      } else {
        flags[body] = true;
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

// ─── help ────────────────────────────────────────────────────────────────────

const HELP = `round — local-first fundraising OS CLI

Usage:
  pnpm round <command> [options]

READ (applied immediately — print only):
  status                          Round model + pipeline summary
  investors list                  Ranked target list
  dataroom status                 Data-room readiness by section
  tasks list                      Open follow-up tasks
  objections list                 Recorded investor objections, newest first
  export summary                  One-page fundraise summary

WRITE (propose by default; pass --yes to apply immediately):
  investors add --name "<name>" [--tier A] [--type Fund] [--fit 8] [--status S]
                [--contact E] [--hq "City"] [--check-size "$250k-$1M"] [--linkedin URL]
                [--x handle] [--website URL] [--fund-vintage "Fund III, $80M, 2024"] [--talking-points "..."]
  investors import <file.csv> [--yes]   (CSV with a name column, or one name per line)
  investors update --id <n> [--status S] [--next-action "..."] [--tier T] [--fit N]
                [--contact E] [--hq "City"] [--check-size R] [--linkedin URL]
                [--x handle] [--website URL] [--fund-vintage "..."] [--talking-points "..."]
                [--last-contact YYYY-MM-DD]
  meeting create --investor <n> --date YYYY-MM-DD [--title "..."] [--stage S]
                [--attendees "Name <email>, ..."] [--source gcal --external-id <id>]
  email log --investor <n> --subject "..." --date YYYY-MM-DD [--snippet "..."]
                [--direction inbound|outbound] [--source gmail] [--external-id <id>]
  tasks add --text "..." [--investor <n>] [--due YYYY-MM-DD]
  tasks done --id <n>
  objections add --text "..." [--investor <n>] [--meeting <n>] [--category C]
  outreach draft --investor <n> --kind follow-up [--subject "..."]

  Write commands record a PENDING proposal in the approval queue; approve it in
  the round.sh app (or re-run with --yes to apply now).

SYNC (read-only network pulls; resulting writes still propose):
  granola sync [--since 14d] [--dry-run] [--transcript]
                                  Pull recent Granola meeting notes; notes whose
                                  attendees/title match a CRM investor become
                                  pending meeting proposals (note markdown is
                                  written to progress/ on approval)
  calcom sync [--since 14d] [--dry-run]
                                  Pull Cal.com bookings; matched bookings become
                                  pending meeting proposals (upcoming → "Meeting
                                  set", past → "Met")
  matcap sync [--since 14d] [--dry-run]
                                  Pull the MatCap advisor pipeline; intros that
                                  match a CRM investor become pending intro +
                                  status proposals, new prospects become adds

  Unmatched meetings are skipped, and a rejected proposal is never re-proposed.

REFRESH (one command to bring the workspace current):
  refresh [--run] [--since 14d] [--ids 1,2,3] [--limit N]
          [--skip-sync] [--skip-reconcile] [--skip-enrich] [--skip-mirror]
                                  Run, in order: connector syncs → reconcile
                                  drifted derived data (MatCap intros, lastContact)
                                  → enrich stale/sparse investors → rebuild the
                                  markdown mirror. Dry-run by default; --run
                                  executes. Each phase skips when its key is
                                  absent. Synced meetings + enrichment stay
                                  pending proposals; reconcile/mirror write
                                  directly (DB backed up first).

BLOCKED (no such command exists — by design):
  Deleting records or files, sending email, uploading or sharing externally, and
  any other networked action are refused — the only network use is the read-only
  integration pulls above. The agent proposes; the founder disposes.

Global:
  --yes        Apply a write command immediately instead of just proposing it.
  -h, --help   Show this help.
`;

// ─── entrypoint ──────────────────────────────────────────────────────────────

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const { positionals, flags } = parseArgs(argv);

  // Claude Code PreToolUse hook (`round hook pretooluse`): reads stdin, captures
  // the edit as a proposal, and emits a deny decision. Routed before help/usage
  // so it never prints human output, and it must run even with no workspace
  // (where it simply allows the tool through). resolveWorkspace pins
  // ROUND_WORKSPACE for the db Proxy when a workspace is present.
  if (positionals[0] === "hook") {
    const hookRoot = resolveWorkspace();
    const { runHook } = await import("./hook");
    return runHook(positionals.slice(1), hookRoot);
  }

  if (flags.help || flags.h || positionals[0] === "help" || positionals.length === 0) {
    process.stdout.write(HELP);
    return positionals.length === 0 ? 1 : 0;
  }

  const root = resolveWorkspace();
  if (!root) {
    process.stderr.write(
      "No round.sh workspace found.\n" +
        "Run inside a workspace folder (one containing round.db), set ROUND_WORKSPACE,\n" +
        "or open a workspace in the round.sh app first.\n",
    );
    return 1;
  }

  // Import everything that touches the DB lazily, AFTER ROUND_WORKSPACE is set.
  const { runCommand } = await import("./commands");
  return runCommand(positionals, flags);
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
