import { ws } from "./paths";
import { readWorkspaceJson } from "./read-json";

/**
 * Reader for `.round/settings.json`. The file is written at scaffold time (see
 * templates.settingsJson) but may be hand-edited or missing in older/legacy
 * workspaces, so every field falls back to the scaffold default.
 */

export type WorkspaceSettings = {
  /** Founding-team ownership floor used by the round model (0..1). */
  teamFloor: number;
  /** Days without contact before an engaged investor counts as stale. */
  staleDays: number;
};

const DEFAULTS: WorkspaceSettings = { teamFloor: 0.5, staleDays: 7 };

export function readWorkspaceSettings(): WorkspaceSettings {
  const raw = readWorkspaceJson<Partial<WorkspaceSettings>>(ws.settings, {});
  return {
    teamFloor: typeof raw.teamFloor === "number" ? raw.teamFloor : DEFAULTS.teamFloor,
    staleDays: typeof raw.staleDays === "number" ? raw.staleDays : DEFAULTS.staleDays,
  };
}
