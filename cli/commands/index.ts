/**
 * Command dispatch for the `round` CLI. Assembles the per-area command arrays
 * into a registry keyed by dispatch key (e.g. "investors add") and routes
 * runCommand to the matching Command. Split out of round.ts so that anything
 * importing the `db` Proxy (and the proposal/model libs) is loaded only AFTER
 * round.ts has pinned ROUND_WORKSPACE. RELATIVE imports throughout.
 */
import type { Flags } from "./io";
import { buildRegistry } from "./registry";
import { readCommands } from "./read";
import { writeCommands } from "./write";
import { syncCommands } from "./sync";
import { refreshCommands } from "./refresh";

const registry = buildRegistry([
  ...readCommands,
  ...writeCommands,
  ...syncCommands,
  ...refreshCommands,
]);

export async function runCommand(positionals: string[], flags: Flags): Promise<number> {
  const [group, sub] = positionals;
  const key = sub ? `${group} ${sub}` : group;

  const cmd = registry.get(key);
  if (!cmd) {
    process.stderr.write(`Unknown command: ${key}\nRun \`pnpm round --help\`.\n`);
    return 1;
  }
  return cmd.run({ positionals, flags });
}
