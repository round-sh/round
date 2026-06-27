/**
 * Synchronous, framework-free file primitives shared by the Next server actions,
 * the `round` CLI, and the agent apply path. Deliberately NOT a `"use server"`
 * module: those may only export async functions, but the CLI hook and
 * `applyProposal` need plain sync helpers and the same path/binary guards.
 */
import {
  closeSync,
  mkdirSync,
  openSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { workspaceRoot } from "./paths";
import { isProtected, resolveInsideRoot } from "./safe-path";

const SNIFF_BYTES = 4096;

/** Extensions we treat as binary without sniffing (mirrors the file tree). */
export const BINARY_EXTENSIONS = new Set([
  ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tiff",
  ".pdf", ".zip", ".tar", ".gz", ".tgz", ".bz2", ".7z", ".rar",
  ".mp3", ".mp4", ".mov", ".wav", ".webm", ".ogg", ".flac", ".m4a",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".so", ".dylib", ".dll", ".exe", ".bin", ".o", ".a",
  ".class", ".jar", ".wasm",
]);

/** Lowercased extension including the dot (`""` when none). */
export function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot).toLowerCase();
}

/** Null-byte sniff over the first SNIFF_BYTES of a file. */
export function sniffBinary(abs: string, size: number): boolean {
  const len = Math.min(size, SNIFF_BYTES);
  if (len === 0) return false;
  const fd = openSync(abs, "r");
  try {
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, 0);
    for (let i = 0; i < len; i++) {
      if (buf[i] === 0) return true;
    }
    return false;
  } finally {
    closeSync(fd);
  }
}

/** True if the (existing) file looks binary by extension or null-byte sniff. */
export function looksBinary(abs: string): boolean {
  if (BINARY_EXTENSIONS.has(extOf(abs))) return true;
  let size = 0;
  try {
    size = statSync(abs).size;
  } catch {
    return false; // missing file (e.g. new write) is not binary
  }
  return sniffBinary(abs, size);
}

/**
 * Resolve an ABSOLUTE path (as Claude Code hands the hook in `tool_input`) to a
 * workspace-relative path inside the active root, or `null` if there is no
 * workspace, the input isn't absolute, or it escapes / equals the root.
 * The absolute-input counterpart to `resolveInsideRoot`.
 */
export function relFromAbs(
  abs: string,
): { root: string; abs: string; rel: string } | null {
  const root = workspaceRoot();
  if (!root || typeof abs !== "string" || !isAbsolute(abs)) return null;
  const resolved = resolve(abs);
  const rel = relative(root, resolved);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
  return { root, abs: resolved, rel: rel.split(sep).join("/") };
}

export type WriteResult =
  | { ok: true; size: number; rel: string }
  | { ok: false; error: string };

/**
 * Core workspace write: refuses protected paths and root escapes, creates parent
 * dirs, writes UTF-8. Pure/sync — callers in the Next layer wrap this and handle
 * cache revalidation; the CLI/apply path calls it directly.
 */
export function writeWorkspaceFileSync(relPath: string, content: string): WriteResult {
  if (typeof relPath !== "string" || !relPath) return { ok: false, error: "Invalid path." };
  if (typeof content !== "string") return { ok: false, error: "Invalid content." };

  const resolved = resolveInsideRoot(relPath);
  if (!resolved) return { ok: false, error: "Path is outside the workspace." };
  if (isProtected(resolved.rel)) return { ok: false, error: "That file is protected." };

  try {
    mkdirSync(dirname(resolved.abs), { recursive: true });
    writeFileSync(resolved.abs, content, "utf8");
    const size = statSync(resolved.abs).size;
    return { ok: true, size, rel: resolved.rel };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to save file." };
  }
}
