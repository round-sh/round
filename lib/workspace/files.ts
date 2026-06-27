"use server";

import {
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  closeSync,
  statSync,
} from "node:fs";
import { join } from "node:path";

import { BINARY_EXTENSIONS, extOf, sniffBinary } from "./file-io";
import { isImageExt } from "./file-kinds";
import { workspaceRoot } from "./paths";
import { resolveInsideRoot } from "./safe-path";

export type FileNode = {
  name: string;
  relPath: string;
  type: "dir" | "file";
  children?: FileNode[];
};

export type FilePreview = {
  path: string;
  size: number;
  kind: "text" | "binary" | "missing";
  content?: string;
  truncated?: boolean;
  isImage?: boolean;
  error?: string;
};

const MAX_ENTRIES_PER_DIR = 2000;
const MAX_TOTAL_ENTRIES = 20_000;
const MAX_DEPTH = 12;
const MAX_TEXT_BYTES = 512 * 1024;

// Machinery the founder never browses, but which dominated the walk — the live
// workspace had 1,300 of 1,716 entries inside `.git` alone. The shell re-walks
// the tree on every navigation, so skipping these is pure win. `.round`/`.claude`
// are intentionally NOT here: those still reach the UI (lifted into the "System"
// group by the sidebar), but their contents are workspace state the app surfaces.
const IGNORED_DIRS = new Set([".git", "node_modules", ".next"]);

// Pure OS/editor droppings with zero value at any depth — never worth a row.
const IGNORED_FILES = new Set([".DS_Store", "Thumbs.db"]);

function compareNodes(a: FileNode, b: FileNode): number {
  if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

type DirEntry = { name: string; type: "dir" | "file" };

function readDirSafe(absDir: string): DirEntry[] {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return [];
  }
  if (entries.length > MAX_ENTRIES_PER_DIR) {
    entries = entries.slice(0, MAX_ENTRIES_PER_DIR);
  }
  const out: DirEntry[] = [];
  for (const dirent of entries) {
    // Skip symlinks entirely to avoid escaping the workspace root.
    if (dirent.isSymbolicLink()) continue;
    if (dirent.isDirectory() && IGNORED_DIRS.has(dirent.name)) continue;
    if (dirent.isFile() && IGNORED_FILES.has(dirent.name)) continue;
    if (dirent.isDirectory()) out.push({ name: dirent.name, type: "dir" });
    else if (dirent.isFile()) out.push({ name: dirent.name, type: "file" });
  }
  return out;
}

/**
 * Recursive workspace listing. Returns the immediate children of the active
 * workspace root, fully expanded down to MAX_DEPTH. Includes hidden files and
 * `.round/`, but skips symlinks and IGNORED_DIRS (.git/node_modules/.next).
 * Returns `[]` when there is no active workspace.
 */
export async function getWorkspaceTree(): Promise<FileNode[]> {
  const root = workspaceRoot();
  if (!root || !existsSync(root)) return [];

  let totalSeen = 0;
  const walk = (absDir: string, relDir: string, depth: number): FileNode[] => {
    if (depth > MAX_DEPTH) return [];
    const raw = readDirSafe(absDir);
    const nodes: FileNode[] = [];
    for (const entry of raw) {
      if (totalSeen >= MAX_TOTAL_ENTRIES) break;
      totalSeen += 1;
      const childRel = relDir ? join(relDir, entry.name) : entry.name;
      const childAbs = join(absDir, entry.name);
      if (entry.type === "dir") {
        nodes.push({
          name: entry.name,
          relPath: childRel,
          type: "dir",
          children: walk(childAbs, childRel, depth + 1),
        });
      } else {
        nodes.push({
          name: entry.name,
          relPath: childRel,
          type: "file",
        });
      }
    }
    nodes.sort(compareNodes);
    return nodes;
  };

  return walk(root, "", 0);
}

/**
 * Read a workspace file for preview. Rejects path traversal and absolute paths.
 * Detects binaries by extension and a null-byte sniff. Caps text content at
 * MAX_TEXT_BYTES (sets `truncated: true` beyond that).
 */
export async function readWorkspaceFile(relPath: string): Promise<FilePreview> {
  if (!relPath || typeof relPath !== "string") {
    return { path: relPath, size: 0, kind: "missing", error: "Invalid path" };
  }
  const resolved = resolveInsideRoot(relPath);
  if (!resolved) {
    return { path: relPath, size: 0, kind: "missing", error: "Invalid path" };
  }
  const { abs } = resolved;
  if (!existsSync(abs)) {
    return { path: relPath, size: 0, kind: "missing" };
  }
  let stat;
  try {
    stat = statSync(abs);
  } catch {
    return { path: relPath, size: 0, kind: "missing" };
  }
  if (!stat.isFile()) {
    return { path: relPath, size: 0, kind: "missing", error: "Not a file" };
  }
  const size = stat.size;
  const ext = extOf(relPath);
  const looksBinary = BINARY_EXTENSIONS.has(ext) || sniffBinary(abs, size);
  if (looksBinary) {
    return { path: relPath, size, kind: "binary", isImage: isImageExt(relPath) };
  }
  try {
    if (size > MAX_TEXT_BYTES) {
      const fd = openSync(abs, "r");
      try {
        const buf = Buffer.alloc(MAX_TEXT_BYTES);
        readSync(fd, buf, 0, MAX_TEXT_BYTES, 0);
        return {
          path: relPath,
          size,
          kind: "text",
          content: buf.toString("utf8"),
          truncated: true,
        };
      } finally {
        closeSync(fd);
      }
    }
    const content = readFileSync(abs, "utf8");
    return { path: relPath, size, kind: "text", content };
  } catch (err) {
    return {
      path: relPath,
      size,
      kind: "missing",
      error: err instanceof Error ? err.message : "Failed to read file",
    };
  }
}
