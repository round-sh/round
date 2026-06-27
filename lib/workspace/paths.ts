import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

import { readActiveWorkspace } from "./active";

/**
 * A round.sh workspace is a real folder on the founder's machine. Everything the
 * app and the `round` CLI touch lives under it:
 *
 *   <workspace>/
 *     round.db            ← structured state (SQLite)
 *     CLAUDE.md README.md ← agent + human orientation
 *     company/ investors/ data-room/ progress/
 *     .round/             ← app internals (manifest, settings, agent log)
 *
 * The active workspace is selected by the desktop shell (or the CLI) and passed
 * down as the ROUND_WORKSPACE env var. When it is unset we fall back to the
 * legacy single-file behaviour so `pnpm dev` keeps working without a workspace.
 */

/** A selected workspace and its display name (from .round/manifest.json). */
export type WorkspaceInfo = { path: string; company: string };

/** A workspace as listed on the welcome screen (one card per fundraise). */
export type WorkspaceCard = {
  name: string;
  slug: string;
  path: string;
  createdAt: string | null;
};

/** The numbered data-room sections (mirrors the diligence-readiness order). */
export const DATA_ROOM_SECTIONS = [
  "01-deck",
  "02-company",
  "03-product",
  "04-market",
  "05-financials",
  "06-legal",
  "07-security",
  "08-customers",
] as const;

/** Top-level folders scaffolded inside every workspace. */
export const WORKSPACE_DIRS = [
  "company",
  "investors",
  "data-room",
  "progress",
  "updates",
  "assets",
  join("assets", "logos"),
  ".round",
  ".claude",
  ...DATA_ROOM_SECTIONS.map((s) => join("data-room", s)),
];

/**
 * The active workspace root, or `null` when running without one (legacy/dev
 * web mode). Read from ROUND_WORKSPACE so it works the same in the Next server
 * process and the CLI.
 */
export function workspaceRoot(): string | null {
  const fromEnv = process.env.ROUND_WORKSPACE?.trim();
  if (fromEnv) return fromEnv;
  return readActiveWorkspace();
}

/**
 * Base directory that holds all named workspaces (Obsidian-style "vault home").
 * Defaults to `./workspaces` inside the repo so a cloned-repo founder needs zero
 * setup; override with ROUND_HOME. Always returned as an absolute path.
 */
export function workspaceHome(): string {
  const home = process.env.ROUND_HOME?.trim();
  const base = home || "workspaces";
  return isAbsolute(base) ? base : resolve(process.cwd(), base);
}

/** Turn a display name into a folder-safe slug: "Acme Seed" → "acme-seed". */
export function slugify(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "fundraise"
  );
}

/**
 * Resolve a free workspace path for `name` under the vault home, suffixing on
 * collision (`acme-seed`, `acme-seed-2`, …). Returns { slug, path }.
 */
export function resolveNewWorkspacePath(name: string): { slug: string; path: string } {
  const home = workspaceHome();
  const base = slugify(name);
  let slug = base;
  let n = 2;
  while (existsSync(join(home, slug))) {
    slug = `${base}-${n++}`;
  }
  return { slug, path: join(home, slug) };
}

/** Throwing accessor for code paths that require a workspace (CLI, scaffold). */
export function requireWorkspaceRoot(): string {
  const root = workspaceRoot();
  if (!root) {
    throw new Error(
      "No workspace selected. Set ROUND_WORKSPACE to a workspace folder (or open one in the desktop app).",
    );
  }
  return root;
}

/**
 * Folder holding generated Drizzle migrations. Used to bring any workspace DB
 * up to the current schema on open (not just on create). Overridable via
 * ROUND_MIGRATIONS_DIR (set by the desktop shell + CLI so it resolves regardless
 * of cwd); defaults to ./drizzle relative to the process cwd.
 */
export function migrationsDir(): string {
  return process.env.ROUND_MIGRATIONS_DIR ?? resolve(process.cwd(), "drizzle");
}

/** Absolute path to the workspace SQLite file (falls back to DATABASE_URL/local.db). */
export function workspaceDbPath(): string {
  const root = workspaceRoot();
  if (root) return join(root, "round.db");
  return process.env.DATABASE_URL ?? "local.db";
}

/** Path helpers relative to the active workspace root. */
export function wsPath(...segments: string[]): string {
  return join(requireWorkspaceRoot(), ...segments);
}

export const ws = {
  db: () => workspaceDbPath(),
  claudeMd: () => wsPath("CLAUDE.md"),
  claudeSettings: () => wsPath(".claude", "settings.json"),
  mcp: () => wsPath(".mcp.json"),
  gitignore: () => wsPath(".gitignore"),
  readme: () => wsPath("README.md"),
  manifest: () => wsPath(".round", "manifest.json"),
  settings: () => wsPath(".round", "settings.json"),
  agentLog: () => wsPath(".round", "agent-log.jsonl"),
  terminalDir: () => wsPath(".round", "terminal"),
  investors: () => wsPath("investors"),
  dataRoom: () => wsPath("data-room"),
  progress: () => wsPath("progress"),
  company: () => wsPath("company"),
};
