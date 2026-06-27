"use server";

import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { revalidatePath } from "next/cache";

import { writeWorkspaceFileSync } from "./file-io";
import { isProtected, isValidName, resolveInsideRoot } from "./safe-path";

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}
function fail(message: string): ActionResult<never> {
  return { ok: false, error: message };
}

function refresh() {
  revalidatePath("/", "layout");
  revalidatePath("/files");
}

/**
 * Overwrite a workspace file with new UTF-8 text. Refuses to touch protected
 * paths or to escape the workspace root. Creates parent directories if missing
 * (lets a not-yet-saved file land in a new folder).
 */
export async function writeWorkspaceFile(
  relPath: string,
  content: string,
): Promise<ActionResult<{ size: number }>> {
  const res = writeWorkspaceFileSync(relPath, content);
  if (!res.ok) return fail(res.error);
  refresh();
  return ok({ size: res.size });
}

/**
 * Create a new empty file at `<parentRel>/<name>`. Refuses if the target
 * already exists. Returns the new relative path so the UI can navigate to it.
 */
export async function createWorkspaceFile(
  parentRel: string,
  name: string,
): Promise<ActionResult<{ relPath: string }>> {
  if (typeof parentRel !== "string") return fail("Invalid parent.");
  if (!isValidName(name)) return fail("Invalid file name.");

  const parent = resolveInsideRoot(parentRel);
  if (!parent) return fail("Parent is outside the workspace.");

  const childRel = parent.rel ? `${parent.rel}/${name}` : name;
  if (isProtected(childRel)) return fail("That location is protected.");

  const targetAbs = join(parent.abs, name);
  if (existsSync(targetAbs)) return fail("A file or folder with that name already exists.");

  try {
    mkdirSync(parent.abs, { recursive: true });
    writeFileSync(targetAbs, "", "utf8");
    refresh();
    return ok({ relPath: childRel });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Failed to create file.");
  }
}

/**
 * Create a new directory at `<parentRel>/<name>`. Refuses if the target
 * already exists.
 */
export async function createWorkspaceFolder(
  parentRel: string,
  name: string,
): Promise<ActionResult<{ relPath: string }>> {
  if (typeof parentRel !== "string") return fail("Invalid parent.");
  if (!isValidName(name)) return fail("Invalid folder name.");

  const parent = resolveInsideRoot(parentRel);
  if (!parent) return fail("Parent is outside the workspace.");

  const childRel = parent.rel ? `${parent.rel}/${name}` : name;
  if (isProtected(childRel)) return fail("That location is protected.");

  const targetAbs = join(parent.abs, name);
  if (existsSync(targetAbs)) return fail("A file or folder with that name already exists.");

  try {
    mkdirSync(targetAbs, { recursive: false });
    refresh();
    return ok({ relPath: childRel });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Failed to create folder.");
  }
}

/**
 * Rename a file or folder in place (same parent). `newName` must not contain
 * a path separator and the target must not already exist.
 */
export async function renameWorkspacePath(
  relPath: string,
  newName: string,
): Promise<ActionResult<{ relPath: string }>> {
  if (!isValidName(newName)) return fail("Invalid name.");

  const src = resolveInsideRoot(relPath);
  if (!src) return fail("Path is outside the workspace.");
  if (isProtected(src.rel)) return fail("That item is protected.");
  if (!existsSync(src.abs)) return fail("Source no longer exists.");

  const parentAbs = dirname(src.abs);
  const destAbs = join(parentAbs, newName);
  if (destAbs === src.abs) return ok({ relPath: src.rel });
  if (existsSync(destAbs)) return fail("A file or folder with that name already exists.");

  const parentRel = src.rel.includes("/")
    ? src.rel.slice(0, src.rel.lastIndexOf("/"))
    : "";
  const newRel = parentRel ? `${parentRel}/${newName}` : newName;
  if (isProtected(newRel)) return fail("That destination is protected.");

  try {
    renameSync(src.abs, destAbs);
    refresh();
    return ok({ relPath: newRel });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Failed to rename.");
  }
}

/**
 * Delete a file or directory (recursive for dirs). Refuses to delete protected
 * paths or the workspace root.
 */
export async function deleteWorkspacePath(
  relPath: string,
): Promise<ActionResult<void>> {
  const src = resolveInsideRoot(relPath);
  if (!src) return fail("Path is outside the workspace.");
  if (isProtected(src.rel)) return fail("That item is protected.");
  if (!existsSync(src.abs)) return fail("Item no longer exists.");

  try {
    rmSync(src.abs, { recursive: true, force: false });
    refresh();
    return ok(undefined);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Failed to delete.");
  }
}

/**
 * Move a file or directory into another folder inside the workspace. Refuses
 * to move a folder into itself or its own descendants and to overwrite an
 * existing entry in the destination.
 */
export async function moveWorkspacePath(
  srcRel: string,
  destDirRel: string,
): Promise<ActionResult<{ relPath: string }>> {
  const src = resolveInsideRoot(srcRel);
  if (!src) return fail("Source is outside the workspace.");
  if (isProtected(src.rel)) return fail("That item is protected.");
  if (!existsSync(src.abs)) return fail("Source no longer exists.");

  const dest = resolveInsideRoot(destDirRel);
  if (!dest) return fail("Destination is outside the workspace.");

  let destStat;
  try {
    destStat = statSync(dest.abs);
  } catch {
    return fail("Destination folder is missing.");
  }
  if (!destStat.isDirectory()) return fail("Destination is not a folder.");

  // Block move of dir into itself or its own descendant.
  const srcWithSep = src.abs.endsWith("/") ? src.abs : `${src.abs}/`;
  if (dest.abs === src.abs || dest.abs.startsWith(srcWithSep)) {
    return fail("Cannot move a folder into itself.");
  }

  const name = src.rel.includes("/")
    ? src.rel.slice(src.rel.lastIndexOf("/") + 1)
    : src.rel;
  const newRel = dest.rel ? `${dest.rel}/${name}` : name;
  if (isProtected(newRel)) return fail("That destination is protected.");

  const destAbs = join(dest.abs, name);
  if (destAbs === src.abs) return ok({ relPath: src.rel });
  if (existsSync(destAbs)) return fail("Destination already has a file with that name.");

  try {
    renameSync(src.abs, destAbs);
    refresh();
    return ok({ relPath: newRel });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Failed to move.");
  }
}
