import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import * as schema from "../../db/schema";
import { investors, roundSources, scenarios } from "../../db/schema";
import type { NewInvestor, NewRoundSource } from "../../db/schema";
import { baseScenario } from "../round/fixtures";
import { serializeScenario } from "../round/serialize";
import type { ScenarioInput } from "../round/types";
import { migrationsDir, WORKSPACE_DIRS } from "./paths";
import {
  claudeMd,
  claudeSettingsJson,
  manifestJson,
  mcpJson,
  profileMd,
  readmeMd,
  settingsJson,
} from "./templates";

export type ScaffoldOptions = {
  /** Display name written into CLAUDE.md / README / profile / manifest. */
  company?: string;
  /** When true, seed the bundled demo investors + round sources. */
  seedDemo?: boolean;
  /** ISO timestamp; injected so callers stay deterministic/testable. */
  createdAt?: string;
};

/** Folder holding the bundled seed JSON (overridable for packaging). */
function seedDir(): string {
  return process.env.ROUND_SEED_DIR ?? join(process.cwd(), "db");
}

/**
 * Folder holding static files copied verbatim into every new workspace
 * (notably .claude/skills + .claude/agents — the bundled skill suite).
 * Overridable for packaging, like seedDir.
 */
function templateDir(): string {
  return process.env.ROUND_TEMPLATE_DIR ?? join(process.cwd(), "assets", "workspace-template");
}

/**
 * Copy the workspace template tree into `root` with the same writeIfMissing
 * semantics as the generated files: founder-edited copies are never clobbered.
 * Missing template dir is fine (packaging without the asset just skips it).
 */
function copyTemplateTree(root: string) {
  const src = templateDir();
  if (!existsSync(src)) {
    // Likely a packaging gap (asset not bundled) or wrong cwd — scaffold still
    // succeeds, but the workspace ships without the bundled skill suite.
    console.warn(`round: workspace template dir not found at ${src}; skipping bundled skills.`);
    return;
  }
  for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = join(entry.parentPath, entry.name);
    const dest = join(root, relative(src, abs));
    if (existsSync(dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(abs, dest);
  }
}

function ensureDirs(root: string) {
  mkdirSync(root, { recursive: true });
  for (const dir of WORKSPACE_DIRS) mkdirSync(join(root, dir), { recursive: true });
}

function writeIfMissing(path: string, contents: string) {
  if (!existsSync(path)) writeFileSync(path, contents);
}

/** Round scenarios always seeded so the model pages are usable from day one. */
const scenarioVariants: { name: string; isDefault: boolean; transform: (s: ScenarioInput) => ScenarioInput }[] = [
  { name: "Base", isDefault: true, transform: (s) => s },
  {
    name: "Sell 15% / round",
    isDefault: false,
    transform: (s) => ({ ...s, rounds: s.rounds.map((r) => (r.kind === "priced" ? { ...r, founderSecondaryPct: 0.15 } : r)) }),
  },
  {
    name: "Lean grants",
    isDefault: false,
    transform: (s) => ({ ...s, grants: s.grants.map((g) => ({ ...g, equityPctEach: g.equityPctEach / 2 })) }),
  },
];

/**
 * Create (or top up) a round.sh workspace at `root`: folder structure, generated
 * orientation files, and a migrated round.db. Idempotent for files (won't clobber
 * existing CLAUDE.md/README/profile) and runs migrations against the workspace DB.
 *
 * Returns the workspace root for chaining.
 */
export function scaffoldWorkspace(root: string, opts: ScaffoldOptions = {}): string {
  const company = opts.company?.trim() || "";
  const createdAt = opts.createdAt ?? new Date().toISOString();

  ensureDirs(root);

  // Orientation files — generated once, then owned by the founder.
  writeIfMissing(join(root, "CLAUDE.md"), claudeMd(company));
  writeIfMissing(join(root, "README.md"), readmeMd(company));
  writeIfMissing(join(root, "company", "profile.md"), profileMd(company));
  writeIfMissing(join(root, ".round", "manifest.json"), JSON.stringify(manifestJson(company, createdAt), null, 2));
  writeIfMissing(join(root, ".round", "settings.json"), JSON.stringify(settingsJson(), null, 2));
  writeIfMissing(join(root, ".round", "agent-log.jsonl"), "");
  // Claude Code hook config: gate agent file edits through the approval queue.
  writeIfMissing(join(root, ".claude", "settings.json"), JSON.stringify(claudeSettingsJson(), null, 2));
  // Project-scope MCP servers (Granola + Exa) for the agent running in this folder.
  writeIfMissing(join(root, ".mcp.json"), JSON.stringify(mcpJson(), null, 2));
  // Bundled skill suite (.claude/skills + .claude/agents) and any other static assets.
  copyTemplateTree(root);

  // Database — migrate, then seed the baseline round scenarios (+ demo data opt-in).
  const dbPath = join(root, "round.db");
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const wdb = drizzle(sqlite, { schema });

  migrate(wdb, { migrationsFolder: migrationsDir() });

  const hasScenarios = wdb.select().from(scenarios).all().length > 0;
  if (!hasScenarios) {
    wdb.insert(scenarios)
      .values(
        scenarioVariants.map((v) => ({
          name: v.name,
          isDefault: v.isDefault,
          data: serializeScenario(v.transform(baseScenario)),
        })),
      )
      .run();
  }

  if (opts.seedDemo) {
    // Ship a generic public sample (*.seed.json); prefer a gitignored
    // *.local.json override when present (our own real list, for local dev).
    const seedFile = (base: string) => {
      const local = join(seedDir(), `${base}.local.json`);
      return existsSync(local) ? local : join(seedDir(), `${base}.seed.json`);
    };
    const investorRows = JSON.parse(readFileSync(seedFile("investors"), "utf8")) as NewInvestor[];
    const sourceRows = JSON.parse(readFileSync(seedFile("round-sources"), "utf8")) as NewRoundSource[];
    wdb.delete(investors).run();
    wdb.delete(roundSources).run();
    wdb.insert(investors).values(investorRows).run();
    wdb.insert(roundSources).values(sourceRows).run();
  }

  sqlite.close();
  return root;
}
