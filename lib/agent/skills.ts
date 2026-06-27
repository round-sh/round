import { readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Read-only inventory of the Claude Code skills (slash commands) and subagents
 * available to the active workspace. Skills live as `<dir>/SKILL.md` folders —
 * workspace-level under `<ws>/.claude/skills/`, user-level under
 * `~/.claude/skills/` — and subagents as single `<ws>/.claude/agents/<name>.md`
 * files. Everything here is best-effort filesystem reading: a missing folder or
 * an unreadable/malformed file is skipped, never thrown.
 *
 * Frontmatter is the same flat `key: value` shape the investor profiles use
 * (see lib/markdown/sync.ts) — we hand-roll the parser rather than pull in a
 * YAML dependency.
 */

/** Where a skill was found: the workspace's `.claude/` or the user's `~/.claude/`. */
export type SkillScope = "workspace" | "user";

/** One skill folder (a slash command): `<dir>/SKILL.md`. */
export type SkillInfo = {
  name: string; // frontmatter `name`, falling back to the folder name
  description: string | null;
  scope: SkillScope;
  dir: string; // folder name on disk (usually equals `name`)
  proposes: string[]; // frontmatter `proposes`, comma-separated proposal kinds it emits
};

/** One subagent file: `.claude/agents/<name>.md`. */
export type AgentInfo = {
  name: string; // frontmatter `name`, falling back to the file basename
  description: string | null;
  tools: string[]; // frontmatter `tools`, comma-separated
  usedBy: string[]; // workspace skills whose body mentions this agent by name
};

/**
 * Parse a leading `--- key: value ... ---` frontmatter block. Returns the flat
 * key/value map plus the markdown body after the closing fence. Files without
 * a (terminated) fence parse as no frontmatter + full body.
 */
function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const lines = raw.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { meta: {}, body: raw };

  const meta: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "---") return { meta, body: lines.slice(i + 1).join("\n") };
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    if (key) meta[key] = line.slice(idx + 1).trim();
  }
  return { meta: {}, body: raw }; // unterminated fence: treat the file as all body
}

/** Read + parse one markdown file, or null when missing/unreadable. */
function readMarkdown(file: string): { meta: Record<string, string>; body: string } | null {
  try {
    return parseFrontmatter(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Subdirectory names of `dir`, or [] when the directory is missing. */
function subdirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** Skills under one `.claude/skills/` root, tagged with their scope. */
function readSkillsDir(skillsDir: string, scope: SkillScope): SkillInfo[] {
  const out: SkillInfo[] = [];
  for (const dir of subdirs(skillsDir)) {
    const parsed = readMarkdown(join(skillsDir, dir, "SKILL.md"));
    if (!parsed) continue; // no SKILL.md → not a skill folder
    out.push({
      name: parsed.meta.name || dir,
      description: parsed.meta.description || null,
      scope,
      dir,
      // What this skill TOUCHES — the proposal kinds it emits, declared in
      // frontmatter and split exactly like an agent's `tools` (advisory: can
      // drift from what the skill actually does, same as the description).
      proposes: (parsed.meta.proposes ?? "")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * All skills visible to the workspace: workspace-level first, then user-level
 * (`~/.claude/skills`), each sorted by name.
 */
export function listSkills(root: string): SkillInfo[] {
  return [
    ...readSkillsDir(join(root, ".claude", "skills"), "workspace"),
    ...readSkillsDir(join(homedir(), ".claude", "skills"), "user"),
  ];
}

/**
 * The workspace's subagents (`.claude/agents/*.md`), sorted by name. `usedBy`
 * is derived by scanning the workspace skill BODIES for each agent's name —
 * descriptions claiming "used by /x" can go stale, so we don't trust them.
 */
export function listAgents(root: string): AgentInfo[] {
  const agentsDir = join(root, ".claude", "agents");
  let files: string[];
  try {
    files = readdirSync(agentsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".md"))
      .map((e) => e.name);
  } catch {
    return [];
  }

  // Skill name → body, for the usedBy scan (workspace skills only — user-level
  // skills aren't part of this fundraise's playbook).
  const skillsDir = join(root, ".claude", "skills");
  const skillBodies: { name: string; body: string }[] = [];
  for (const dir of subdirs(skillsDir)) {
    const parsed = readMarkdown(join(skillsDir, dir, "SKILL.md"));
    if (parsed) skillBodies.push({ name: parsed.meta.name || dir, body: parsed.body });
  }

  const out: AgentInfo[] = [];
  for (const file of files) {
    const parsed = readMarkdown(join(agentsDir, file));
    if (!parsed) continue;
    const name = parsed.meta.name || file.replace(/\.md$/, "");
    out.push({
      name,
      description: parsed.meta.description || null,
      tools: (parsed.meta.tools ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      usedBy: skillBodies
        .filter((s) => s.body.includes(name))
        .map((s) => s.name)
        .sort((a, b) => a.localeCompare(b)),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
