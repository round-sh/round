"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { nowIso } from "@/lib/format";
import { agentActions, contacts, investors, investorSignals, type InvestorSignal } from "@/db/schema";
import { generateSignalsDigest, MAX_DIGEST_SIGNALS } from "@/lib/ai/signals-digest";
import { generateTalkingPoints } from "@/lib/ai/talking-points";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { applyProposal, createProposal, rejectProposal } from "@/lib/agent/proposals";
import { normalizeInvestorType } from "@/lib/crm/investor-types";
import { parseInvestorsImport } from "@/lib/crm/import";
import {
  buildEnrichmentPatch,
  normalizeXHandle,
  researchFund,
  researchPeople,
  synthesizeFit,
  type AiSynthesis,
  type FundResearch,
  type PeopleResearch,
  type ResearchedPerson,
} from "@/lib/enrichment/investor";
import { normalize } from "@/lib/integrations/match";
import { syncInvestorFeed } from "@/lib/twitter/investor-feed";
import { fetchInvestorSignals, hasExaKey } from "@/lib/signals/exa";
import { fetchAndCacheInvestorLogo } from "@/lib/investors/logo";
import { writeInvestorProfile } from "@/lib/markdown/sync";
import { commitWorkspace } from "@/lib/workspace/git";
import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * Research-side actions for the investor detail sheet: live signals (Exa) and
 * generated talking points (Anthropic). Generation returns text only — nothing
 * is written until the founder explicitly saves, and that save (like all
 * founder-direct mutations) snapshots to markdown + git.
 *
 * Plus the investors-table surface: founder-direct add (their click IS the
 * approval, mirroring the pipeline actions), and the enrichment stepper — three
 * research steps the client drives sequentially for honest progress, composed
 * into an `investors.update` proposal the founder reviews field-by-field.
 */

const PIPELINE_PATHS = ["/crm/pipeline", "/crm/investors", "/overview"];

function revalidatePipeline() {
  for (const p of PIPELINE_PATHS) revalidatePath(p);
}

/**
 * Source and cache an investor's mark (angel headshot / firm favicon) when the
 * row has none yet, pointing `investors.logo` at it. Best-effort: a miss or a
 * network failure leaves the monogram fallback in place and never surfaces as an
 * error, so this can ride along with add + signals-refresh without risking them.
 */
async function ensureInvestorLogo(investorId: number): Promise<void> {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv || inv.logo) return;
  try {
    const result = await fetchAndCacheInvestorLogo(inv);
    if (result) {
      db.update(investors)
        .set({ logo: result.path, updatedAt: nowIso() })
        .where(eq(investors.id, investorId))
        .run();
    }
  } catch {
    /* monogram fallback — never block the caller on a logo miss */
  }
}

export async function refreshInvestorSignals(
  investorId: number,
): Promise<{ ok: boolean; added?: number; warning?: string; error?: string }> {
  if (!hasExaKey()) {
    return { ok: false, error: "EXA_API_KEY is not set — add it to .env.local to pull signals." };
  }
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };

  let fetched;
  try {
    fetched = await fetchInvestorSignals(inv);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const existing = new Set(
    db
      .select({ url: investorSignals.url })
      .from(investorSignals)
      .where(eq(investorSignals.investorId, investorId))
      .all()
      .map((r) => r.url)
      .filter(Boolean),
  );
  const fresh = fetched.filter((s) => !s.url || !existing.has(s.url));
  if (fresh.length > 0) db.insert(investorSignals).values(fresh).run();
  db.update(investors)
    .set({ signalsFetchedAt: nowIso() })
    .where(eq(investors.id, investorId))
    .run();

  // Digest pass — best-effort; the fetch already succeeded, so a digest
  // failure is a warning, not an error. Like the signals themselves this is
  // derived external data: no markdown mirror, no git snapshot. The ordering
  // MUST mirror getInvestorDetail's signal ordering so the digest's [n]
  // citations line up with the rendered source list.
  let warning: string | undefined;
  if (hasAnthropicKey()) {
    const all = db
      .select()
      .from(investorSignals)
      .where(eq(investorSignals.investorId, investorId))
      .orderBy(
        sql`${investorSignals.publishedAt} IS NULL`,
        desc(investorSignals.publishedAt),
        desc(investorSignals.fetchedAt),
      )
      .all();
    if (all.length > 0) {
      try {
        const digest = await generateSignalsDigest(inv, all.slice(0, MAX_DIGEST_SIGNALS));
        if (digest) {
          db.update(investors)
            .set({ signalsDigest: digest, signalsDigestAt: nowIso() })
            .where(eq(investors.id, investorId))
            .run();
        } else {
          warning = "Signals refreshed, but the digest came back empty — try again.";
        }
      } catch (err) {
        warning = `Signals refreshed, but the digest failed: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    }
  }

  // Opportunistically backfill the investor's mark while we're already doing
  // network work for them — only when they don't have one yet.
  await ensureInvestorLogo(investorId);

  revalidatePipeline();
  return { ok: true, added: fresh.length, warning };
}

/**
 * Pull this investor's X feed — the firm's own handle plus every contact's
 * handle, merged and scored — and cache it (lib/twitter/investor-feed). Mirrors
 * refreshInvestorSignals: an on-demand, read-only pull of external data, so no
 * markdown mirror and no git snapshot. `feedFetchedAt` stamps every successful
 * run (even a 0-post one) so "pulled, nothing new" still reads as fresh.
 */
export async function refreshInvestorFeed(
  investorId: number,
): Promise<{
  ok: boolean;
  added?: number;
  scanned?: number;
  handles?: string[];
  warning?: string;
  error?: string;
}> {
  let report;
  try {
    report = await syncInvestorFeed(investorId);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!report.ok) return { ok: false, error: report.error };

  db.update(investors)
    .set({ feedFetchedAt: nowIso() })
    .where(eq(investors.id, investorId))
    .run();

  // Budget ran out mid-pull — surface it so the founder knows the feed may be
  // partial (the monthly X read cap is shared with the Engage feed).
  const warning = report.truncated
    ? "Monthly X read budget reached — the feed may be incomplete."
    : undefined;

  revalidatePipeline();
  return {
    ok: true,
    added: report.added,
    scanned: report.scanned,
    handles: report.handles,
    warning,
  };
}

export async function generateTalkingPointsAction(
  investorId: number,
): Promise<{ ok: boolean; text?: string; error?: string }> {
  if (!hasAnthropicKey()) {
    return {
      ok: false,
      error: "ANTHROPIC_API_KEY is not set — add it to .env.local to generate talking points.",
    };
  }
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };
  const signals: InvestorSignal[] = db
    .select()
    .from(investorSignals)
    .where(eq(investorSignals.investorId, investorId))
    .all();

  try {
    const text = await generateTalkingPoints(inv, signals);
    if (!text) return { ok: false, error: "The model returned an empty response — try again." };
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Founder reviewed the generated draft in the sheet — their click IS the approval. */
export async function saveTalkingPoints(
  investorId: number,
  text: string,
): Promise<{ ok: boolean; warning?: string; error?: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Nothing to save." };
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };

  db.update(investors)
    .set({ talkingPoints: trimmed, updatedAt: nowIso() })
    .where(eq(investors.id, investorId))
    .run();

  let warning: string | undefined;
  const fresh = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (fresh) {
    try {
      writeInvestorProfile(fresh);
    } catch (err) {
      warning = `Saved, but the markdown profile didn't sync: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, `Talking points: ${inv.name}`);

  revalidatePipeline();
  return { ok: true, warning };
}

// ─── Add investor (founder-direct) ───────────────────────────────────────────

const INVESTOR_TIERS = new Set(["A", "B", "C"]);

function validUrl(value: string | undefined): string | null | undefined {
  if (!value?.trim()) return null;
  const s = value.trim();
  if (!/^https?:\/\//i.test(s)) return undefined; // undefined = invalid
  try {
    new URL(s);
    return s;
  } catch {
    return undefined;
  }
}

/** Founder-direct create: insert → markdown mirror → git snapshot → revalidate. */
export async function createInvestor(input: {
  name: string;
  website?: string;
  linkedin?: string;
  xHandle?: string;
  type?: string;
  tier?: string;
  checkSize?: string;
}): Promise<{ ok: boolean; id?: number; warning?: string; error?: string }> {
  const name = input.name?.trim();
  if (!name) return { ok: false, error: "Name is required." };
  if (input.tier && !INVESTOR_TIERS.has(input.tier)) {
    return { ok: false, error: `Tier must be A, B, or C.` };
  }
  const website = validUrl(input.website);
  if (website === undefined) return { ok: false, error: "Website must be an http(s) URL." };
  const linkedin = validUrl(input.linkedin);
  if (linkedin === undefined) return { ok: false, error: "LinkedIn must be an http(s) URL." };
  let xHandle: string | null = null;
  if (input.xHandle?.trim()) {
    xHandle = normalizeXHandle(input.xHandle) ?? null;
    if (!xHandle) {
      return { ok: false, error: "X must be a handle (@acme) or an x.com profile URL." };
    }
  }

  const [created] = db
    .insert(investors)
    .values({
      name,
      website,
      linkedin,
      xHandle,
      type: normalizeInvestorType(input.type),
      tier: input.tier || null,
      checkSize: input.checkSize?.trim() || null,
    })
    .returning({ id: investors.id })
    .all();

  // Source a mark from the just-provided LinkedIn/X/website before we mirror to
  // markdown, so the new investor shows their real avatar/favicon immediately.
  await ensureInvestorLogo(created.id);

  let warning: string | undefined;
  const fresh = db.select().from(investors).where(eq(investors.id, created.id)).get();
  if (fresh) {
    try {
      writeInvestorProfile(fresh);
    } catch (err) {
      warning = `Added, but the markdown profile didn't sync: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  const root = workspaceRoot();
  if (root) await commitWorkspace(root, `Add investor: ${name}`);

  revalidatePipeline();
  return { ok: true, id: created.id, warning };
}

/**
 * Bulk import investors from pasted CSV / a name-per-line list. Founder-direct
 * like {@link createInvestor} (applies immediately, not via the proposal queue —
 * that's the CLI/agent path). Invalid URLs are dropped per-row rather than
 * failing the whole batch; one git snapshot covers the import.
 */
export async function importInvestors(
  text: string,
): Promise<{ ok: boolean; count: number; errors: string[]; error?: string }> {
  const { rows, errors } = parseInvestorsImport(text);
  if (!rows.length) {
    return { ok: false, count: 0, errors, error: "No investors found to import." };
  }

  const values = rows.map((r) => ({
    name: r.name,
    type: normalizeInvestorType(r.type),
    tier: r.tier && INVESTOR_TIERS.has(r.tier) ? r.tier : null,
    hq: r.hq ?? null,
    stage: r.stage ?? null,
    checkSize: r.checkSize ?? null,
    website: validUrl(r.website) ?? null, // invalid/empty → null (don't fail the batch)
    linkedin: validUrl(r.linkedin) ?? null,
    xHandle: r.xHandle ?? null,
    contact: r.contact ?? null,
    fit: typeof r.fit === "number" ? r.fit : null,
    notes: r.notes ?? null,
  }));

  // .returning() yields the full inserted rows — no per-row re-select needed.
  const created = db.insert(investors).values(values).returning().all();

  // Mirror markdown best-effort (cheap, local); skip per-row logo fetch — that
  // runs later via refresh/fetch-logos so a large paste stays fast.
  for (const fresh of created) {
    try {
      writeInvestorProfile(fresh);
    } catch {
      /* a mirror failure shouldn't fail the import */
    }
  }

  const root = workspaceRoot();
  if (root) await commitWorkspace(root, `Import ${created.length} investors`);
  revalidatePipeline();
  return { ok: true, count: created.length, errors };
}

/**
 * Toggle the founder's shortlist star. Founder-direct like the rest, and it
 * mirrors to markdown frontmatter — but no git snapshot: starring is a focus
 * gesture, not a record change worth a commit each click.
 */
export async function setInvestorStarred(
  id: number,
  starred: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const inv = db.select().from(investors).where(eq(investors.id, id)).get();
  if (!inv) return { ok: false, error: `Investor #${id} not found.` };
  db.update(investors).set({ starred, updatedAt: nowIso() }).where(eq(investors.id, id)).run();
  try {
    const fresh = db.select().from(investors).where(eq(investors.id, id)).get();
    if (fresh) writeInvestorProfile(fresh);
  } catch {
    /* best-effort mirror */
  }
  revalidatePipeline();
  return { ok: true };
}

// ─── Enrichment stepper ──────────────────────────────────────────────────────
// The client calls these in sequence (fund → people → signals → compose) so the
// stepper shows real per-step progress; the intermediate research JSON rides
// through the client and is re-sanitized in buildEnrichmentPatch at compose.

export async function researchFundAction(
  investorId: number,
): Promise<{ ok: boolean; research?: FundResearch; sources?: string[]; error?: string }> {
  if (!hasExaKey()) {
    return { ok: false, error: "EXA_API_KEY is not set — add it to .env.local to enrich." };
  }
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };
  try {
    const { research, sources } = await researchFund(inv);
    return { ok: true, research, sources };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function researchPeopleAction(
  investorId: number,
): Promise<{ ok: boolean; people?: PeopleResearch; sources?: string[]; error?: string }> {
  if (!hasExaKey()) {
    return { ok: false, error: "EXA_API_KEY is not set — add it to .env.local to enrich." };
  }
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };
  try {
    const { people, sources } = await researchPeople(inv);
    return { ok: true, people, sources };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type EnrichmentField = {
  key: string;
  label: string;
  old: string | number | null;
  next: string | number;
};

const ENRICHMENT_FIELD_LABELS: Record<string, string> = {
  hq: "HQ",
  stage: "Stage focus",
  checkSize: "Check size",
  leadsRound: "Leads rounds",
  notableBets: "Notable bets",
  fundVintage: "Fund vintage",
  website: "Website",
  linkedin: "LinkedIn",
  xHandle: "X handle",
  contact: "Contact",
  warmPath: "Warm path",
  about: "About",
  whyFit: "Why fit",
  fit: "Fit",
  talkingPoints: "Talking points",
};

const ENRICHMENT_SUMMARY_PREFIX = "Enrichment:";

/**
 * Fold the research into a reviewable `investors.update` proposal. Re-validates
 * everything server-side (the research round-tripped through the client), runs
 * the Sonnet synthesis when a key is present, and replaces any prior pending
 * enrichment proposal for this investor so retries don't pile up.
 */
export async function composeEnrichmentAction(
  investorId: number,
  research: FundResearch | null,
  people: PeopleResearch | null,
  sources: string[],
): Promise<{
  ok: boolean;
  proposalId?: number;
  fields?: EnrichmentField[];
  skippedAi?: boolean;
  /** How many people were queued as contacts.add proposals. */
  contactsProposed?: number;
  error?: string;
}> {
  const inv = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!inv) return { ok: false, error: `Investor #${investorId} not found.` };

  let ai: AiSynthesis = {};
  const skippedAi = !hasAnthropicKey();
  if (!skippedAi) {
    const signals = db
      .select()
      .from(investorSignals)
      .where(eq(investorSignals.investorId, investorId))
      .all();
    try {
      ai = await synthesizeFit(inv, research, people, signals);
    } catch {
      ai = {}; // research-only patch still lands; the review shows what's there
    }
  }

  // Structured people → one contacts.add proposal each (org-level facts stay on
  // the investors.update patch). Done first so people are proposed even when no
  // org field changed.
  const peopleProposed = proposeResearchedContacts(investorId, people?.people ?? []);

  const patch = buildEnrichmentPatch(inv, research, people, ai);
  const keys = Object.keys(patch);
  if (keys.length === 0) return { ok: true, fields: [], skippedAi, contactsProposed: peopleProposed };

  // Replace any prior pending enrichment for this investor (retry = supersede).
  const pending = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, "investors.update"), eq(agentActions.status, "pending")))
    .all();
  for (const row of pending) {
    if (!row.summary.startsWith(ENRICHMENT_SUMMARY_PREFIX)) continue;
    try {
      const payload = JSON.parse(row.payload) as { id?: number };
      if (payload.id === investorId) rejectProposal(row.id);
    } catch {
      /* ignore unparseable rows */
    }
  }

  const cleanSources = Array.from(
    new Set((sources ?? []).filter((s) => typeof s === "string" && /^https?:\/\//.test(s))),
  ).slice(0, 12);

  const proposalId = createProposal({
    kind: "investors.update",
    summary: `${ENRICHMENT_SUMMARY_PREFIX} ${inv.name} (${keys.length} field${keys.length === 1 ? "" : "s"})`,
    payload: { id: investorId, patch, sources: cleanSources },
  });

  const fields: EnrichmentField[] = keys.map((key) => ({
    key,
    label: ENRICHMENT_FIELD_LABELS[key] ?? key,
    old: (inv[key as keyof typeof inv] as string | number | null) ?? null,
    next: patch[key],
  }));

  revalidatePipeline();
  revalidatePath("/agent/approvals");
  return { ok: true, proposalId, fields, skippedAi, contactsProposed: peopleProposed };
}

/**
 * Queue a `contacts.add` proposal per researched person not already on the org
 * (matched by email or name) and not already pending from a prior enrichment
 * run (superseded, so retries don't pile up). Returns how many were proposed.
 */
function proposeResearchedContacts(investorId: number, researched: ResearchedPerson[]): number {
  if (researched.length === 0) return 0;

  const existing = db.select().from(contacts).where(eq(contacts.investorId, investorId)).all();
  const haveEmail = new Set(existing.map((c) => c.email?.toLowerCase()).filter(Boolean));
  const haveName = new Set(existing.map((c) => normalize(c.name)));

  // Supersede prior pending exa contacts for this org (retry = replace).
  const pending = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, "contacts.add"), eq(agentActions.status, "pending")))
    .all();
  for (const row of pending) {
    try {
      const c = (JSON.parse(row.payload) as { contact?: Record<string, unknown> }).contact;
      if (c?.investorId === investorId && c?.source === "exa") rejectProposal(row.id);
    } catch {
      /* ignore unparseable rows */
    }
  }

  let count = 0;
  for (const p of researched) {
    const emailKey = p.email?.toLowerCase() ?? null;
    const nameKey = normalize(p.name);
    if (emailKey && haveEmail.has(emailKey)) continue;
    if (haveName.has(nameKey)) continue;
    haveName.add(nameKey);
    if (emailKey) haveEmail.add(emailKey);

    createProposal({
      kind: "contacts.add",
      summary: `Enrichment: add ${p.name}${p.role ? ` (${p.role})` : ""} → contact`,
      payload: {
        contact: {
          investorId,
          name: p.name,
          email: p.email,
          role: p.role,
          linkedin: p.linkedin,
          xHandle: p.xHandle,
          source: "exa",
        },
      },
    });
    count += 1;
  }
  return count;
}

/** Apply the founder-accepted subset of an enrichment proposal. */
export async function approveEnrichment(
  proposalId: number,
  acceptedFields: string[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    await applyProposal(proposalId, { acceptedFields });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePipeline();
  revalidatePath("/agent/approvals");
  return { ok: true };
}

export async function rejectEnrichment(proposalId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    rejectProposal(proposalId);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePipeline();
  revalidatePath("/agent/approvals");
  return { ok: true };
}
