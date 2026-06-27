import { readFileSync } from "node:fs";

import { workspaceRoot } from "./paths";

/**
 * Read and JSON-parse a file in the active workspace, returning `fallback` when
 * there is no workspace or the file is missing/malformed. The shared shape
 * behind readWorkspaceSettings and readMcpServerNames — callers post-process the
 * parsed value (field coercion, key extraction) themselves. `pathFn` is a `ws.*`
 * accessor (deferred so it isn't evaluated, and won't throw, before the
 * workspace check).
 */
export function readWorkspaceJson<T>(pathFn: () => string, fallback: T): T {
  if (!workspaceRoot()) return fallback;
  try {
    return JSON.parse(readFileSync(pathFn(), "utf8")) as T;
  } catch {
    return fallback;
  }
}
