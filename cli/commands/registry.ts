/**
 * The `round` CLI command registry. A Command pairs a dispatch key (e.g.
 * "investors add") with a run function; buildRegistry indexes them by key.
 */
import type { Flags } from "./io";

export type CommandContext = { positionals: string[]; flags: Flags };
export type Command = { key: string; run: (ctx: CommandContext) => number | Promise<number> };

export function buildRegistry(commands: Command[]): Map<string, Command> {
  const registry = new Map<string, Command>();
  for (const command of commands) {
    // The old single switch made a duplicate dispatch key a compile error;
    // keep that invariant now that keys are spread across the area modules.
    if (registry.has(command.key)) {
      throw new Error(`Duplicate CLI command key: "${command.key}"`);
    }
    registry.set(command.key, command);
  }
  return registry;
}
