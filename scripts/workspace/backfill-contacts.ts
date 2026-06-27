/**
 * One-time backfill of the structured `contacts` table from the legacy
 * free-text `investors.contact` field. Each org's contact prose
 * ("Pete Soderling (Founding Partner), jane@fund.com") becomes one row per
 * discovered person, so the attendee→investor matcher (lib/integrations/match.ts)
 * and the new People UI have structured data to work with.
 *
 * Parsing reuses the exact splitters/regex the matcher already uses
 * (contactPersonNames, EMAIL_RE) so the backfill and live matching agree on what
 * "a person" is. Generic inboxes (info@, investments@) are NOT turned into a
 * person — the org's domain already matches via the free-text fallback + website.
 *
 * Idempotent: skips a person already present for the org (by normalized email or
 * name), so it's safe to re-run after enrichment/manual edits have added some.
 * The legacy `contact` column is left untouched (matcher fallback during rollout).
 *
 * Usage (dry-run prints the plan and exits):
 *   ROUND_WORKSPACE=$(pwd)/workspaces/<your-workspace> pnpm exec tsx \
 *     scripts/workspace/backfill-contacts.ts [--write]
 */

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { contacts, investors } from "../../db/schema";
import { EMAIL_RE, normalize } from "../../lib/integrations/match";
import { writeInvestorProfile } from "../../lib/markdown/sync";
import { backupDb } from "./lib";

const write = process.argv.includes("--write");

/** Local parts that are shared inboxes, never a person. */
const GENERIC_LOCALPARTS = new Set([
  "info",
  "investments",
  "invest",
  "hello",
  "hi",
  "contact",
  "team",
  "deals",
  "ir",
  "founders",
  "partners",
  "ventures",
  "admin",
  "office",
  "general",
  "inbound",
  "pitch",
  "apply",
]);

type ParsedPerson = { name: string; email: string | null; role: string | null };

/** Surname particles allowed lowercase inside a name ("van", "de"…). */
const NAME_PARTICLES = new Set(["van", "von", "de", "der", "den", "del", "la", "le", "di", "da", "bin", "al"]);

/** Lowercase tokens that mark Exa narration, not a person. */
const PROSE_STOP = new Set([
  "does", "not", "have", "please", "use", "official", "channels", "provided",
  "publicly", "listed", "website", "contact", "email", "unknown", "available",
  "via", "see", "visit", "no", "their", "his", "her", "the", "a", "an", "is",
  "are", "no.", "n/a", "team", "info",
]);

/** Title-case a derived token-name ("jane doe" → "Jane Doe"). */
function titleCase(s: string): string {
  return s.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** A person name from an email local part, when it looks like one. */
function nameFromEmail(email: string): string | null {
  const local = email.slice(0, email.indexOf("@")).toLowerCase();
  if (GENERIC_LOCALPARTS.has(local)) return null;
  const tokens = local.split(/[._-]+/).filter((t) => /^[a-z]{2,}$/.test(t));
  if (tokens.length < 2) return null; // "jane" alone isn't a confident person name
  return titleCase(tokens.join(" "));
}

/** Split on separators at paren depth 0, so "(Co-founder, GP)" stays together. */
function splitSegments(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0) {
      if (/[,;·•|/&]/.test(ch) || ch === "—") {
        out.push(cur);
        cur = "";
        continue;
      }
      // " and " separator (word-boundary), only outside parens.
      if (s.slice(i, i + 5).toLowerCase() === " and ") {
        out.push(cur);
        cur = "";
        i += 4;
        continue;
      }
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** True when `text` reads like a real person name (2–4 capitalized tokens). */
function looksLikeName(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 4) return false;
  return tokens.every((t) => {
    const lower = t.toLowerCase().replace(/[.,]/g, "");
    if (PROSE_STOP.has(lower)) return false;
    if (NAME_PARTICLES.has(lower)) return true;
    // A name token: starts uppercase, letters/diacritics/.'- only, no digits.
    return /^[A-ZÀ-Þ][A-Za-zÀ-ÿ'’.-]*$/.test(t);
  });
}

/** Parse one investor's free-text contact prose into people. */
function parseContacts(contact: string): ParsedPerson[] {
  const people: ParsedPerson[] = [];
  for (const rawSeg of splitSegments(contact)) {
    const seg = rawSeg.trim();
    if (!seg) continue;

    const email = seg.match(EMAIL_RE)?.[0]?.toLowerCase() ?? null;
    const roleMatch = seg.match(/\(([^)]+)\)/);
    const role = roleMatch?.[1]?.trim() || null;

    // Name = segment minus email, angle brackets, and parenthetical role.
    const candidate = seg
      .replace(EMAIL_RE, " ")
      .replace(/[<>]/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const name = looksLikeName(candidate) ? candidate : email ? nameFromEmail(email) ?? "" : "";
    if (!name) continue; // prose, generic inbox, or unparseable — skip as a person

    people.push({ name, email, role });
  }
  return people;
}

type Plan = { id: number; orgName: string; add: ParsedPerson[] };

const rows = db.select().from(investors).all();
const plans: Plan[] = [];

for (const inv of rows) {
  if (!inv.contact?.trim()) continue;
  const parsed = parseContacts(inv.contact);
  if (parsed.length === 0) continue;

  const existing = db.select().from(contacts).where(eq(contacts.investorId, inv.id)).all();
  const seenEmails = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean));
  const seenNames = new Set(existing.map((c) => normalize(c.name)));

  const add: ParsedPerson[] = [];
  for (const p of parsed) {
    const emailKey = p.email?.toLowerCase() ?? null;
    const nameKey = normalize(p.name);
    if (emailKey && seenEmails.has(emailKey)) continue;
    if (seenNames.has(nameKey)) continue;
    if (add.some((x) => normalize(x.name) === nameKey || (emailKey && x.email?.toLowerCase() === emailKey))) {
      continue; // dedupe within this org's new batch
    }
    add.push(p);
  }
  if (add.length === 0) continue;

  // First discovered person becomes primary only when the org has none yet.
  plans.push({ id: inv.id, orgName: inv.name, add });
}

if (plans.length === 0) {
  console.log("Nothing to backfill — no parseable people in free-text contacts (or all already present).");
  process.exit(0);
}

const totalPeople = plans.reduce((n, p) => n + p.add.length, 0);
console.log(`${plans.length} org(s), ${totalPeople} contact(s) to add:\n`);
for (const plan of plans) {
  console.log(`  #${plan.id} ${plan.orgName}:`);
  for (const p of plan.add) {
    const bits = [p.role ? `(${p.role})` : null, p.email ?? null].filter(Boolean).join(" ");
    console.log(`     - ${p.name}${bits ? ` — ${bits}` : ""}`);
  }
}

if (!write) {
  console.log(`\nDry run. Re-run with --write to apply.`);
  process.exit(0);
}

backupDb();

for (const plan of plans) {
  const hasPrimary = db
    .select({ primary: contacts.primary })
    .from(contacts)
    .where(eq(contacts.investorId, plan.id))
    .all()
    .some((c) => c.primary);

  plan.add.forEach((p, i) => {
    db.insert(contacts)
      .values({
        investorId: plan.id,
        name: p.name,
        email: p.email,
        role: p.role,
        primary: !hasPrimary && i === 0,
        source: "backfill",
      })
      .run();
  });

  const fresh = db.select().from(investors).where(eq(investors.id, plan.id)).get();
  if (fresh) writeInvestorProfile(fresh);
}

console.log(`\nAdded ${totalPeople} contact(s) across ${plans.length} org(s) and re-mirrored markdown.`);
