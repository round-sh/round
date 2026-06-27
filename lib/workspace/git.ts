/**
 * The invisible undo-net beneath a workspace. Every workspace is a git repo so
 * any edit — agent apply, manual save, CLI write — is recoverable, regardless of
 * whether the review UI gated it. We use `isomorphic-git` (pure JS) rather than
 * shelling out to a `git` binary: founders may not have git installed, and a
 * bundled pure-JS implementation with an explicit author makes commits
 * deterministic and host-config-independent.
 *
 * Everything here is BEST-EFFORT: a git failure must never block a save or an
 * approval, so callers get `{ ok }` / `{ oid }` results, never exceptions.
 */
import { existsSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import { join } from "node:path";

import * as isoGit from "isomorphic-git";

import { getBranding } from "../branding";

// isomorphic-git is CJS-with-default; under some ESM interops the named members
// live on `.default`. Resolve once so `git.init`/`git.add`/… are always present.
const git = ((isoGit as unknown as { default?: typeof isoGit }).default ??
  isoGit) as typeof isoGit;

/** Commit author — pulled from branding so a forked build stamps its own
 * identity. Read lazily so an in-app rebrand applies on the next launch. */
function author(): { name: string; email: string } {
  const b = getBranding();
  return { name: b.gitAuthorName, email: b.gitAuthorEmail };
}

/** What `.gitignore` should contain in a fresh workspace. */
const GITIGNORE = ["round.db-wal", "round.db-shm", ".DS_Store", ""].join("\n");

/** True when `<root>/.git` exists. */
export function isRepo(root: string): boolean {
  return existsSync(join(root, ".git"));
}

/**
 * Ensure a git repo exists at `root`. If missing: `git init`, write `.gitignore`
 * (only if absent), stage everything, and make the initial commit. Idempotent —
 * safe to call on every workspace open. Never throws.
 */
export async function ensureRepo(root: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (isRepo(root)) return { ok: true };
    await git.init({ fs, dir: root, defaultBranch: "main" });
    const gitignorePath = join(root, ".gitignore");
    if (!existsSync(gitignorePath)) writeFileSync(gitignorePath, GITIGNORE);
    await git.add({ fs, dir: root, filepath: "." });
    await git.commit({ fs, dir: root, author: author(), message: "Initial workspace snapshot" });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Stage and commit changes at `root`. Stages `relPaths` if given, else the whole
 * tree (`.`, honoring `.gitignore`). Returns the new commit oid, or `null` when
 * the working tree was already clean. Best-effort; never throws.
 */
export async function commitWorkspace(
  root: string,
  message: string,
  relPaths?: string[],
): Promise<{ oid: string | null; error?: string }> {
  try {
    if (!isRepo(root)) {
      const init = await ensureRepo(root);
      if (!init.ok) return { oid: null, error: init.error };
    }
    // Skip empty commits: a file is dirty vs HEAD when its workdir status differs.
    const matrix = await git.statusMatrix({ fs, dir: root });
    const dirty = matrix.some(([, head, workdir]) => head !== workdir);
    if (!dirty) return { oid: null };

    if (relPaths && relPaths.length > 0) {
      for (const rel of relPaths) {
        // `add` throws if the file was deleted; fall back to `remove` so commits
        // of deletions still work.
        try {
          await git.add({ fs, dir: root, filepath: rel });
        } catch {
          await git.remove({ fs, dir: root, filepath: rel }).catch(() => {});
        }
      }
    } else {
      await git.add({ fs, dir: root, filepath: "." });
    }

    const oid = await git.commit({ fs, dir: root, author: author(), message });
    return { oid };
  } catch (err) {
    return { oid: null, error: err instanceof Error ? err.message : String(err) };
  }
}
