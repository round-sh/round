/**
 * Pure helpers for the investor dedupe sweep (scripts/workspace/dedupe-investors.ts).
 * No DB / fs imports, so they're unit-testable in isolation (dedupe-investors.test.ts)
 * and importing them never triggers the runner's side effects.
 */

import { STATUSES } from "../../lib/crm/stages";
import { nameKey, nameSimilarity } from "../../lib/integrations/similarity";
import type { Investor } from "../../db/schema";

/** Default name-similarity gate. Higher than the add-time flag (0.8) because a
 * sweep HARD-merges (deletes rows), so we bias toward precision over recall. */
export const DEFAULT_MIN_SIM = 0.85;

/** nameKeys at or below this length are too generic to merge on name alone
 * (e.g. "Zed Angels"/"Zed Ventures" both reduce to "zed") — require a shared
 * firm domain to corroborate. */
const SHORT_KEY_LEN = 3;

const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "yahoo.com", "ymail.com", "icloud.com", "me.com", "mac.com", "proton.me",
  "protonmail.com", "pm.me", "aol.com", "hey.com", "fastmail.com",
]);
const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

// Unordered name pairs that must NEVER merge even if similar (a fund vs its GP
// tracked separately, two distinct funds with near-identical names). Lowercased
// names joined by "|", order-insensitive (see blocked()).
export const NEVER_MERGE: Set<string> = new Set([
  // "basis set ventures|lan xuezhao",
]);

export type Activity = { meetings: number; tasks: number; drafts: number; objections: number; signals: number };
export const ZERO_ACTIVITY: Activity = { meetings: 0, tasks: 0, drafts: 0, objections: 0, signals: 0 };

// ─── field reconciliation ────────────────────────────────────────────────────

/** Funnel progress rank; parked/terminal statuses (Passed/On hold) sort below all. */
const PROGRESS: readonly string[] = STATUSES.filter((s) => s !== "Passed" && s !== "On hold");
export function statusRank(status: string | null): number {
  return status ? PROGRESS.indexOf(status) : -1;
}

/** Best (most advanced) status across a cluster; falls back to the first non-null. */
export function bestStatus(statuses: (string | null)[]): string | null {
  let best: string | null = null;
  let bestRank = -2;
  for (const s of statuses) {
    const r = statusRank(s);
    if (r > bestRank) {
      bestRank = r;
      best = s;
    }
  }
  return best ?? statuses.find((s) => s) ?? null;
}

/** A>B>C; null when neither has a tier. */
export function bestTier(a: string | null, b: string | null): string | null {
  const order: Record<string, number> = { A: 3, B: 2, C: 1 };
  const ra = a ? order[a] ?? 0 : 0;
  const rb = b ? order[b] ?? 0 : 0;
  return ra >= rb ? a : b;
}

/** Non-freemail email domains mentioned in a free-text contact/notes field. */
export function domainsIn(text: string | null): Set<string> {
  const out = new Set<string>();
  if (!text) return out;
  for (const m of text.matchAll(EMAIL_RE)) {
    const dom = m[1]?.toLowerCase();
    if (dom && !FREEMAIL.has(dom)) out.add(dom);
  }
  return out;
}

const COMPLETENESS_FIELDS: (keyof Investor)[] = [
  "about", "whyFit", "notableBets", "talkingPoints", "website", "linkedin", "logo", "fundVintage",
];
export function completenessScore(inv: Investor): number {
  let n = 0;
  for (const f of COMPLETENESS_FIELDS) if (inv[f] != null && inv[f] !== "") n += 1;
  return n;
}

function activityTotal(a: Activity): number {
  return a.meetings + a.tasks + a.drafts + a.objections + a.signals;
}

/**
 * Choose the survivor: richest data + most pipeline activity + furthest-along
 * status wins; tiebreak on activity, then the oldest row (lowest id) so ids stay
 * stable. Returns the survivor and the rest (losers).
 */
export function pickSurvivor(
  cluster: Investor[],
  activityById: Map<number, Activity>,
): { survivor: Investor; losers: Investor[] } {
  const act = (id: number) => activityById.get(id) ?? ZERO_ACTIVITY;
  const score = (inv: Investor) =>
    completenessScore(inv) * 2 +
    activityTotal(act(inv.id)) * 3 +
    Math.max(0, statusRank(inv.status)) +
    (inv.starred ? 1 : 0);
  const ranked = [...cluster].sort((a, b) => {
    const d = score(b) - score(a);
    if (d !== 0) return d;
    const av = activityTotal(act(a.id));
    const bv = activityTotal(act(b.id));
    if (av !== bv) return bv - av;
    return a.id - b.id; // oldest wins the tie
  });
  return { survivor: ranked[0], losers: ranked.slice(1) };
}

/** Scalar fields filled from a loser only when the survivor's is empty. */
const FILL_IF_EMPTY: (keyof Investor)[] = [
  "type", "contact", "hq", "stage", "checkSize", "leadsRound", "leadCandidate",
  "about", "whyFit", "notableBets", "warmPath", "talkingPoints", "nextAction",
  "link", "linkedin", "xHandle", "website", "logo", "fundVintage",
];

/**
 * Build the survivor patch from its losers. Survivor keeps its own non-empty
 * scalars; gaps fill from the first loser that has them. Pipeline/judgment fields
 * take the strongest across the cluster. Notes are concatenated with a merge
 * provenance line. Pure — no DB writes.
 */
export function reconcile(survivor: Investor, losers: Investor[], today: string): Partial<Investor> {
  const all = [survivor, ...losers];
  const patch: Partial<Investor> = {};

  for (const f of FILL_IF_EMPTY) {
    if (survivor[f] == null || survivor[f] === "") {
      const fromLoser = losers.find((l) => l[f] != null && l[f] !== "");
      if (fromLoser) (patch as Record<string, unknown>)[f] = fromLoser[f];
    }
  }

  const status = bestStatus(all.map((r) => r.status));
  if (status && status !== survivor.status) patch.status = status;

  const maxNum = (key: keyof Investor) => {
    const vals = all.map((r) => r[key]).filter((v): v is number => typeof v === "number");
    return vals.length ? Math.max(...vals) : null;
  };
  const maxStr = (key: keyof Investor) => {
    const vals = all.map((r) => r[key]).filter((v): v is string => typeof v === "string" && v !== "");
    return vals.length ? vals.sort().at(-1)! : null;
  };

  const fit = maxNum("fit");
  if (fit != null && fit !== survivor.fit) patch.fit = fit;
  const committed = maxNum("committedAmount");
  if (committed != null && committed !== survivor.committedAmount) patch.committedAmount = committed;

  const tier = bestTier(survivor.tier, losers.map((l) => l.tier).reduce(bestTier, null));
  if (tier && tier !== survivor.tier) patch.tier = tier;

  const ranks = all.map((r) => r.rank).filter((v): v is number => typeof v === "number");
  if (ranks.length) {
    const minRank = Math.min(...ranks);
    if (minRank !== survivor.rank) patch.rank = minRank;
  }

  if (!survivor.starred && losers.some((l) => l.starred)) patch.starred = true;

  const lastContact = maxStr("lastContactAt");
  if (lastContact && lastContact !== survivor.lastContactAt) patch.lastContactAt = lastContact;

  const withDigest = all.filter((r) => r.signalsDigest && r.signalsDigestAt);
  if (withDigest.length) {
    const newest = withDigest.sort((a, b) => (a.signalsDigestAt! < b.signalsDigestAt! ? 1 : -1))[0];
    if (newest.id !== survivor.id) {
      patch.signalsDigest = newest.signalsDigest;
      patch.signalsDigestAt = newest.signalsDigestAt;
    }
  }

  const note = `Merged duplicate${losers.length > 1 ? "s" : ""} ${losers
    .map((l) => `#${l.id} (${l.name})`)
    .join(", ")} on ${today}.`;
  const priorNotes = all.map((r) => r.notes?.trim()).filter(Boolean) as string[];
  patch.notes = [...new Set(priorNotes), note].join("\n");

  return patch;
}

// ─── cluster detection (union-find) ──────────────────────────────────────────

export function blocked(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return NEVER_MERGE.has(`${x}|${y}`) || NEVER_MERGE.has(`${y}|${x}`);
}

/**
 * Whether two investors should be considered the same firm. Name similarity is
 * the gate, but a tiny name key ("zed") needs a shared firm domain to corroborate,
 * and a shared domain lets a slightly weaker name match through.
 */
export function isDuplicate(a: Investor, b: Investor, minSim: number): boolean {
  if (blocked(a.name, b.name)) return false;
  const sim = nameSimilarity(a.name, b.name);
  const shortKey = Math.min(nameKey(a.name).length, nameKey(b.name).length) <= SHORT_KEY_LEN;
  const sharedDomain = [...domainsIn(a.contact)].some((d) => domainsIn(b.contact).has(d));
  if (sharedDomain && sim >= 0.6) return true; // same domain + similar name
  if (shortKey) return false; // generic short key needs the domain corroboration above
  return sim >= minSim;
}

/** Group investors into duplicate clusters (size ≥ 2) via union-find. */
export function findClusters(rows: Investor[], minSim: number): Investor[][] {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: number, b: number) => parent.set(find(a), find(b));
  for (const r of rows) parent.set(r.id, r.id);

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      if (isDuplicate(rows[i], rows[j], minSim)) union(rows[i].id, rows[j].id);
    }
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const byRoot = new Map<number, Investor[]>();
  for (const r of rows) {
    const root = find(r.id);
    (byRoot.get(root) ?? byRoot.set(root, []).get(root)!).push(byId.get(r.id)!);
  }
  return [...byRoot.values()].filter((c) => c.length > 1);
}
