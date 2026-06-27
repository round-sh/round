"use server";

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import { revalidatePath } from "next/cache";

import { clearActiveWorkspace, readActiveWorkspace, writeActiveWorkspace } from "./active";
import { ensureRepo } from "./git";
import {
  resolveNewWorkspacePath,
  workspaceHome,
  workspaceRoot,
  type WorkspaceCard,
  type WorkspaceInfo,
} from "./paths";
import { scaffoldWorkspace } from "./scaffold";

/** The currently-open workspace (env or pointer), with its display name. */
export async function getActiveWorkspaceInfo(): Promise<WorkspaceInfo | null> {
  const path = workspaceRoot();
  if (!path || !existsSync(join(path, "round.db"))) return null;
  let company = "";
  try {
    const manifest = JSON.parse(readFileSync(join(path, ".round", "manifest.json"), "utf8")) as { company?: string };
    company = manifest.company ?? "";
  } catch {
    /* manifest optional */
  }
  return { path, company };
}

/**
 * Primary onboarding path: create a fundraise by name. The app picks the folder
 * (ROUND_HOME/<slug>) so the founder never types a path. Returns the new info.
 */
export async function createNamedWorkspace(input: {
  name: string;
  seedDemo?: boolean;
}): Promise<WorkspaceInfo> {
  const name = input.name?.trim();
  if (!name) throw new Error("Give your fundraise a name.");
  const { path } = resolveNewWorkspacePath(name);
  scaffoldWorkspace(path, { company: name, seedDemo: input.seedDemo });
  await ensureRepo(path);
  writeActiveWorkspace(path);
  revalidatePath("/", "layout");
  return { path, company: name };
}

/** Every fundraise found under the vault home, newest first (for the switcher). */
export async function listWorkspaces(): Promise<WorkspaceCard[]> {
  const home = workspaceHome();
  if (!existsSync(home)) return [];
  const cards: WorkspaceCard[] = [];
  for (const entry of readdirSync(home)) {
    const path = join(home, entry);
    try {
      if (!statSync(path).isDirectory()) continue;
      if (!existsSync(join(path, "round.db"))) continue;
    } catch {
      continue;
    }
    let name = entry;
    let createdAt: string | null = null;
    try {
      const manifest = JSON.parse(
        readFileSync(join(path, ".round", "manifest.json"), "utf8"),
      ) as { company?: string; createdAt?: string };
      if (manifest.company?.trim()) name = manifest.company.trim();
      createdAt = manifest.createdAt ?? null;
    } catch {
      /* manifest optional — fall back to folder name */
    }
    cards.push({ name, slug: basename(path), path, createdAt });
  }
  cards.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return cards;
}

/** Create a brand-new workspace at `path` and make it active. */
export async function createWorkspace(input: {
  path: string;
  company?: string;
  seedDemo?: boolean;
}): Promise<WorkspaceInfo> {
  const path = input.path?.trim();
  if (!path) throw new Error("Choose a folder for your workspace.");
  scaffoldWorkspace(path, { company: input.company, seedDemo: input.seedDemo });
  await ensureRepo(path);
  writeActiveWorkspace(path);
  revalidatePath("/", "layout");
  return { path, company: input.company?.trim() ?? "" };
}

/** Open an existing workspace folder (must contain round.db). */
export async function openWorkspace(input: { path: string }): Promise<WorkspaceInfo> {
  const path = input.path?.trim();
  if (!path) throw new Error("Choose a workspace folder.");
  if (!existsSync(join(path, "round.db"))) {
    throw new Error("That folder isn't a round.sh workspace (no round.db found).");
  }
  await ensureRepo(path); // retro-init existing workspaces created before git backbone
  writeActiveWorkspace(path);
  revalidatePath("/", "layout");
  // Re-read the manifest of the opened workspace for its name.
  const info = await getActiveWorkspaceInfo();
  return info ?? { path, company: "" };
}

/** Whether any workspace is currently open. */
export async function hasActiveWorkspace(): Promise<boolean> {
  return readActiveWorkspace() != null || process.env.ROUND_WORKSPACE != null;
}

/** Close the current workspace (returns the founder to the create/open gate). */
export async function closeWorkspace(): Promise<void> {
  clearActiveWorkspace();
  revalidatePath("/", "layout");
}
