import type { FileNode } from "@/lib/workspace/files";

export type CreateKind = "file" | "folder";

export const DRAG_MIME = "application/x-round-file-path";

export const TOP_LEVEL_DEFAULT_OPEN = new Set([
  "company",
  "investors",
  "data-room",
  "progress",
]);

// Top-level entries the founder never works in: the local databases, agent
// runtime state (`.round`), and tooling config (`.claude`, `.mcp.json`,
// `.gitignore`). They stay on disk and remain reachable under a collapsed
// "System" group, but are lifted out of the main list so the workspace reads as
// the founder's jobs to be done — company, data room, investors, progress —
// alongside README.md and CLAUDE.md.
const SYSTEM_TOP_LEVEL = new Set([
  ".claude",
  ".round",
  ".mcp.json",
  ".gitignore",
]);

/** True for a top-level entry that belongs in the "System" group, not the main list. */
export function isSystemTopLevel(name: string): boolean {
  if (SYSTEM_TOP_LEVEL.has(name)) return true;
  // Database files plus their SQLite sidecars (-wal/-shm/-journal), and the
  // stale pre-rename `raise.db`. Matched by prefix so sidecars never leak.
  if (name.startsWith("round.db") || name.startsWith("raise.db")) return true;
  return false;
}

/** Split top-level workspace entries into founder-facing files vs system machinery. */
export function partitionTree(tree: FileNode[]): {
  files: FileNode[];
  system: FileNode[];
} {
  const files: FileNode[] = [];
  const system: FileNode[] = [];
  for (const node of tree) {
    if (isSystemTopLevel(node.name)) system.push(node);
    else files.push(node);
  }
  return { files, system };
}

type RoundBridge = { reveal?: (path: string) => void };

export function bridge(): RoundBridge | undefined {
  return (globalThis as unknown as { round?: RoundBridge }).round;
}

export function fileHref(relPath: string): string {
  return `/files?path=${encodeURIComponent(relPath)}`;
}

export function isProtectedPath(relPath: string): boolean {
  if (!relPath) return true;
  if (
    relPath === "round.db" ||
    relPath === "round.db-wal" ||
    relPath === "round.db-shm"
  ) {
    return true;
  }
  return relPath === ".round" || relPath.startsWith(".round/");
}

/**
 * A drop is forbidden when the destination folder is the dragged item itself or
 * one of its descendants (you can't move a folder into itself).
 */
export function isDropForbidden(
  targetRel: string,
  draggingRel: string | null,
): boolean {
  if (!draggingRel) return false;
  return targetRel === draggingRel || targetRel.startsWith(`${draggingRel}/`);
}

/** Shared visual treatment for an active drop target (folder or root). */
export const DROP_TARGET_CLASS =
  "bg-sidebar-accent ring-2 ring-inset ring-sidebar-ring";

export type DragState = {
  dragOverPath: string | null;
  setDragOverPath: (p: string | null) => void;
  draggingPath: string | null;
  setDraggingPath: (p: string | null) => void;
};

export type SharedNodeProps = DragState & {
  node: FileNode;
  depth: number;
  activePath: string | null;
  onCreated: (relPath: string, kind: CreateKind) => void;
};
