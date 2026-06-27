import { isAbsolute, join, normalize, relative, sep } from "node:path";

import { workspaceRoot } from "./paths";

/**
 * Workspace files/folders that mutating actions refuse to touch (rename,
 * delete, overwrite, move). Protects the SQLite DB and the app-internal
 * `.round/` directory from accidental corruption via the file tree UI.
 *
 * Compared case-sensitively against the workspace-relative path (with `/`
 * separator) or the first segment.
 */
const PROTECTED_PATHS = new Set([
  "round.db",
  "round.db-wal",
  "round.db-shm",
]);

const PROTECTED_PREFIXES = [".round", ".git", ".claude"];

/**
 * Resolve a workspace-relative path to an absolute path inside the active
 * workspace root, or `null` if there's no workspace, the input is empty,
 * absolute, or escapes the root. Centralised so every mutating action shares
 * the same traversal guard.
 */
export function resolveInsideRoot(
  relPath: string,
): { root: string; abs: string; rel: string } | null {
  const root = workspaceRoot();
  if (!root) return null;
  if (typeof relPath !== "string") return null;
  // Empty path = the workspace root itself; mutations must target something inside.
  if (relPath !== "" && !relPath.trim()) return null;
  if (isAbsolute(relPath)) return null;
  const normalized = relPath === "" ? "" : normalize(relPath);
  if (normalized === ".." || normalized.startsWith(`..${sep}`)) return null;
  const abs = normalized === "" ? root : join(root, normalized);
  const rel = relative(root, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return { root, abs, rel: rel.split(sep).join("/") };
}

/**
 * True when the workspace-relative path is reserved (workspace root, round.db
 * family, or anything under `.round/`). Callers should surface a clear error.
 */
export function isProtected(relPath: string): boolean {
  if (!relPath || relPath === "" || relPath === ".") return true;
  const norm = relPath.split(sep).join("/");
  if (PROTECTED_PATHS.has(norm)) return true;
  const firstSeg = norm.split("/")[0];
  if (PROTECTED_PREFIXES.includes(firstSeg)) return true;
  return false;
}

/** Reject names that would let users escape the parent or create hidden paths. */
export function isValidName(name: string): boolean {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (trimmed === "." || trimmed === "..") return false;
  if (trimmed.includes("/") || trimmed.includes("\\")) return false;
  if (trimmed.includes("\0")) return false;
  if (trimmed.length > 255) return false;
  return true;
}
