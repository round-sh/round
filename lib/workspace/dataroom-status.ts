import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { DATA_ROOM_SECTIONS, workspaceRoot } from "./paths";

/**
 * Diligence-readiness status of the data room — the single source of truth for
 * the in-app readiness UI that the scaffold + CLAUDE.md promise via
 * `round dataroom status` but never surfaced before. Pure filesystem read over
 * the folders the founder already owns; no new schema.
 */

/** Human-facing label for a numbered section folder ("05-financials" → "Financials"). */
function sectionLabel(section: string): string {
  const bare = section.replace(/^\d+-/, "");
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

/** One data-room section's readiness, mapped onto its folder on disk. */
export type DataRoomSection = {
  /** The numbered folder name, e.g. "05-financials". */
  section: string;
  /** Sentence-case label, e.g. "Financials". */
  label: string;
  /** True when the folder holds at least one non-hidden file. */
  present: boolean;
  /** Count of non-hidden files in the folder (recursing into subfolders). */
  fileCount: number;
  /** Workspace-relative path to the folder, e.g. "data-room/05-financials". */
  relPath: string;
};

/** The rollup across all sections — drives the StatCard headline. */
export type DataRoomRollup = { ready: number; total: number; pct: number };

/** The full readiness snapshot the landing renders. */
export type DataRoomStatus = {
  sections: DataRoomSection[];
  rollup: DataRoomRollup;
};

/**
 * Count non-hidden files inside a section folder, recursing into subfolders so a
 * founder who nests by year/topic (e.g. `05-financials/2025/model.xlsx`) still
 * reads as "present". Dotfiles/symlinks skipped; depth-capped for safety. Cheap
 * by design — small folders at workspace scale.
 */
function countFiles(absDir: string, depth = 0): number {
  if (depth > 6 || !existsSync(absDir)) return 0;
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let n = 0;
  for (const dirent of entries) {
    if (dirent.name.startsWith(".")) continue; // skip dotfiles
    if (dirent.isSymbolicLink()) continue;
    if (dirent.isFile()) n += 1;
    else if (dirent.isDirectory()) n += countFiles(join(absDir, dirent.name), depth + 1);
  }
  return n;
}

/**
 * Walk `data-room/<section>` for each numbered section and report whether it
 * holds at least one real file, plus a ready/total/pct rollup. Returns every
 * section as "missing" when there is no active workspace.
 */
export function getDataRoomStatus(): DataRoomStatus {
  const root = workspaceRoot();

  const sections: DataRoomSection[] = DATA_ROOM_SECTIONS.map((section) => {
    const relPath = `data-room/${section}`;
    const fileCount = root ? countFiles(join(root, "data-room", section)) : 0;
    return {
      section,
      label: sectionLabel(section),
      present: fileCount > 0,
      fileCount,
      relPath,
    };
  });

  const ready = sections.filter((s) => s.present).length;
  const total = sections.length;
  const pct = total === 0 ? 0 : Math.round((ready / total) * 100);

  return { sections, rollup: { ready, total, pct } };
}
