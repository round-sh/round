import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { eq } from "drizzle-orm";

import { db } from "../../db";
import { contacts, investors, meetings, objections, type Investor } from "../../db/schema";
import { slugify, ws } from "../workspace/paths";

/**
 * Markdown mirror of an investor. The SQLite row is the source of truth; this
 * writes a human-readable briefing (and machine-readable YAML frontmatter) to
 * `<ws>/investors/<slug>.md` so the founder (and any external editor / agent)
 * can read and skim relationships without the app. Writes are idempotent
 * overwrites — the file is fully regenerated from the row each time.
 *
 * We hand-roll a tiny frontmatter reader/writer (simple "key: value" lines) to
 * avoid pulling in a YAML dependency for this single, flat shape.
 */

/** The frontmatter keys mirrored from the investor row. */
const FRONTMATTER_KEYS = [
  "id",
  "name",
  "status",
  "tier",
  "type",
  "fit",
  "linkedin",
  "xHandle",
  "website",
  "checkSize",
  "fundVintage",
  "committedAmount",
  "lastContactAt",
  "nextActionDueAt",
  "starred",
] as const;

type FrontmatterKey = (typeof FRONTMATTER_KEYS)[number];
export type InvestorFrontmatter = Partial<Record<FrontmatterKey, string>>;

/** Absolute path to an investor's markdown profile for a given slug. */
function profilePath(slug: string): string {
  return join(ws.investors(), `${slug}.md`);
}

/** Render `key: value`, quoting nothing fancy — values are simple scalars. */
function fmLine(key: string, value: string | number | null | undefined): string {
  return `${key}: ${value ?? ""}`;
}

/** Body section: a heading plus its content, or a placeholder when empty. */
function section(heading: string, content: string | null | undefined): string {
  const body = content?.trim();
  return `## ${heading}\n\n${body && body.length > 0 ? body : "_None yet._"}\n`;
}

/**
 * The investor's meetings, newest first, as markdown bullets. Synced meetings
 * link to their note in `progress/` (relative from `investors/`) and carry a
 * source tag. Best-effort: a DB hiccup renders as the empty placeholder rather
 * than failing the whole profile write.
 */
function conversationHistory(investorId: number): string | null {
  try {
    const rows = db
      .select()
      .from(meetings)
      .where(eq(meetings.investorId, investorId))
      .all()
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id);
    if (rows.length === 0) return null;
    return rows
      .map((m) => {
        const date = m.date ?? "undated";
        const title = m.title ?? "Meeting";
        const link = m.filePath ? ` ([note](../${m.filePath}))` : "";
        const src = m.source !== "manual" ? ` · ${m.source === "calcom" ? "cal.com" : m.source}` : "";
        return `- ${date} — ${title}${link}${src}`;
      })
      .join("\n");
  } catch {
    return null;
  }
}

/**
 * The investor's recorded objections, newest first, as markdown bullets.
 * Best-effort like conversationHistory: a DB hiccup renders as the empty
 * placeholder rather than failing the whole profile write.
 */
function objectionsList(investorId: number): string | null {
  try {
    const rows = db
      .select()
      .from(objections)
      .where(eq(objections.investorId, investorId))
      .all()
      .sort((a, b) => b.id - a.id);
    if (rows.length === 0) return null;
    return rows
      .map((o) => `- ${o.category ? `**${o.category}** — ` : ""}${o.detail ?? ""}`)
      .join("\n");
  } catch {
    return null;
  }
}

/**
 * The org's people, primary first, as markdown bullets (name — role · email ·
 * LinkedIn). Best-effort like the other lists.
 */
function peopleList(investorId: number): string | null {
  try {
    const rows = db
      .select()
      .from(contacts)
      .where(eq(contacts.investorId, investorId))
      .all()
      .sort((a, b) => Number(b.primary) - Number(a.primary) || a.id - b.id);
    if (rows.length === 0) return null;
    return rows
      .map((c) => {
        const parts = [
          c.role ? `*${c.role}*` : null,
          c.email ?? null,
          c.linkedin ? `[LinkedIn](${c.linkedin})` : null,
        ].filter(Boolean);
        const tail = parts.length ? ` — ${parts.join(" · ")}` : "";
        return `- **${c.name}**${c.primary ? " (primary)" : ""}${tail}`;
      })
      .join("\n");
  } catch {
    return null;
  }
}

/**
 * Write `<ws>/investors/<slug>.md` from an investor row. Idempotent overwrite.
 * Returns the absolute file path written.
 */
export function writeInvestorProfile(inv: Investor): string {
  const slug = slugify(inv.name);
  const dir = ws.investors();
  mkdirSync(dir, { recursive: true });

  const frontmatter = [
    "---",
    fmLine("id", inv.id),
    fmLine("name", inv.name),
    fmLine("status", inv.status),
    fmLine("tier", inv.tier),
    fmLine("type", inv.type),
    fmLine("fit", inv.fit),
    fmLine("linkedin", inv.linkedin),
    fmLine("xHandle", inv.xHandle),
    fmLine("website", inv.website),
    fmLine("checkSize", inv.checkSize),
    fmLine("fundVintage", inv.fundVintage),
    fmLine("committedAmount", inv.committedAmount),
    fmLine("lastContactAt", inv.lastContactAt),
    fmLine("nextActionDueAt", inv.nextActionDueAt),
    fmLine("starred", inv.starred ? "true" : "false"),
    "---",
  ].join("\n");

  const body = [
    `# ${inv.name}`,
    "",
    section("About", inv.about),
    section("Why fit", inv.whyFit),
    section("Notable investments", inv.notableBets),
    section("Talking points", inv.talkingPoints),
    section("People", peopleList(inv.id)),
    section("Relationship path", inv.warmPath),
    section("Conversation history", conversationHistory(inv.id)),
    section("Objections", objectionsList(inv.id)),
    section("Next action", inv.nextAction),
    section("Notes", inv.notes),
  ].join("\n");

  const file = profilePath(slug);
  writeFileSync(file, `${frontmatter}\n\n${body}`);
  return file;
}

/**
 * Rebuild every investor's markdown mirror from the current DB rows. The bulk
 * counterpart to `writeInvestorProfile` — used after direct writes that bypass
 * the proposals layer (the `remirror-investors` script, the `round refresh`
 * repair pass) so `investors/*.md` never lags the table. Best-effort per row.
 */
export function remirrorAllInvestors(): { written: number; total: number } {
  const rows = db.select().from(investors).all();
  let written = 0;
  for (const inv of rows) {
    try {
      writeInvestorProfile(inv);
      written += 1;
    } catch (err) {
      console.warn(`could not mirror ${inv.name}: ${(err as Error).message}`);
    }
  }
  return { written, total: rows.length };
}

/**
 * Parse the YAML-ish frontmatter from `<ws>/investors/<slug>.md`. Reads only the
 * leading `--- ... ---` block as flat `key: value` lines. Returns `null` when the
 * file is missing; an empty object when it has no frontmatter.
 */
export function readInvestorProfileFrontmatter(slug: string): InvestorFrontmatter | null {
  const file = profilePath(slug);
  if (!existsSync(file)) return null;

  const raw = readFileSync(file, "utf8");
  const lines = raw.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return {};

  const out: InvestorFrontmatter = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "---") break;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if ((FRONTMATTER_KEYS as readonly string[]).includes(key)) {
      out[key as FrontmatterKey] = value;
    }
  }
  return out;
}
