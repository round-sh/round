import { and, eq } from "drizzle-orm";

import { db } from "../../db";
import { nowIso } from "../format";
import { agentActions, investors, meetings, type Investor } from "../../db/schema";
import { localIso, parseDbDate } from "../crm/dates";

/**
 * Idempotent, dry-run-aware repairs for derived/denormalized data that drifts
 * from its source-of-truth tables. Each function returns a small report so the
 * caller (`round refresh`) can print a summary. Direct writes — these are
 * additive/derived corrections, not founder-reviewable mutations, so they bypass
 * the proposals layer (the caller backs up the DB first).
 */

// ── MatCap intros ────────────────────────────────────────────────────────────

export type MatcapReconcileReport = {
  created: number;
  alreadyLogged: number;
  /** Adds whose investor name resolves to 0 or >1 rows — skipped, reported. */
  unresolved: string[];
};

/**
 * Backfill the intro meeting for MatCap new-prospects that were added before the
 * intro-at-add-time fix (an applied `investors.add` carrying a `matcapId`, with
 * no `source=matcap` meeting). Matches the investor by the name stored on the
 * add payload; uses the real `matcapId` as `external_id`, so the unique
 * (source, external_id) index makes this safe to re-run AND keeps a later
 * `syncMatcap` from double-logging. Mirrors what `addInvestor` now does inline.
 */
export function reconcileMatcapIntros(opts: { dryRun: boolean }): MatcapReconcileReport {
  const report: MatcapReconcileReport = { created: 0, alreadyLogged: 0, unresolved: [] };

  const adds = db
    .select()
    .from(agentActions)
    .where(and(eq(agentActions.kind, "investors.add"), eq(agentActions.status, "applied")))
    .all();

  // Existing matcap intro external ids — the idempotency guard.
  const loggedIds = new Set(
    db
      .select({ externalId: meetings.externalId })
      .from(meetings)
      .where(eq(meetings.source, "matcap"))
      .all()
      .map((m) => m.externalId)
      .filter((id): id is string => Boolean(id)),
  );

  // name → investor rows, to resolve the add's investor and flag ambiguity.
  const byName = new Map<string, Investor[]>();
  for (const inv of db.select().from(investors).all()) {
    const list = byName.get(inv.name) ?? [];
    list.push(inv);
    byName.set(inv.name, list);
  }

  for (const row of adds) {
    let payload: { matcapId?: string; investor?: { name?: string; lastContactAt?: string } };
    try {
      payload = JSON.parse(row.payload);
    } catch {
      continue;
    }
    const matcapId = payload.matcapId;
    const name = payload.investor?.name;
    if (!matcapId || !name) continue;
    if (loggedIds.has(matcapId)) {
      report.alreadyLogged += 1;
      continue;
    }

    const matches = byName.get(name) ?? [];
    if (matches.length !== 1) {
      report.unresolved.push(`${name} (${matches.length} matches)`);
      continue;
    }
    const inv = matches[0];

    report.created += 1;
    if (!opts.dryRun) {
      const date = payload.investor?.lastContactAt ?? nowIso().slice(0, 10);
      db.insert(meetings)
        .values({
          investorId: inv.id,
          date,
          title: `MatCap intro: ${inv.name}`,
          attendees: inv.contact,
          stage: inv.status,
          summary: `Warm intro via MatCap (advisor) — ${inv.status}.`,
          notes: "Backfilled MatCap intro (advisor pipeline).",
          filePath: null,
          source: "matcap",
          externalId: matcapId,
        })
        .run();
      loggedIds.add(matcapId); // guard against duplicate adds in the same run
    }
  }

  return report;
}

// ── lastContactAt ──────────────────────────────────────────────────────────

export type LastContactReconcileReport = {
  updated: number;
  /** Sample of changes for the summary: "Name: <old> → <new>". */
  changes: string[];
};

/**
 * Recompute each investor's `lastContactAt` from their meetings. Today it's only
 * stamped at meeting-create time, so a directly-inserted meeting (e.g. the MatCap
 * backfill above) or a later-dated meeting can leave the cache behind. ADVANCE-
 * ONLY: we bump `lastContactAt` to the newest past meeting when that's later than
 * what's stored (or stored is null) — never pull it back, so a send-stamped
 * contact (which leaves no meeting row) is preserved.
 */
export function reconcileLastContact(opts: { dryRun: boolean; now?: Date }): LastContactReconcileReport {
  const now = opts.now ?? new Date();
  const today = localIso(now);
  const report: LastContactReconcileReport = { updated: 0, changes: [] };

  const rows = db.select().from(investors).all();
  const allMeetings = db.select().from(meetings).all();

  // Newest past meeting date (YYYY-MM-DD) per investor.
  const latestByInvestor = new Map<number, string>();
  for (const m of allMeetings) {
    if (m.investorId == null) continue;
    const when = parseDbDate(m.date);
    if (!when) continue;
    const day = localIso(when);
    if (day > today) continue; // future bookings aren't contact yet
    const prev = latestByInvestor.get(m.investorId);
    if (!prev || day > prev) latestByInvestor.set(m.investorId, day);
  }

  for (const inv of rows) {
    const desired = latestByInvestor.get(inv.id);
    if (!desired) continue;
    const current = inv.lastContactAt ? inv.lastContactAt.slice(0, 10) : null;
    if (current && current >= desired) continue; // advance-only

    report.updated += 1;
    if (report.changes.length < 10) report.changes.push(`${inv.name}: ${current ?? "∅"} → ${desired}`);
    if (!opts.dryRun) {
      db.update(investors)
        .set({ lastContactAt: desired, updatedAt: nowIso() })
        .where(eq(investors.id, inv.id))
        .run();
    }
  }

  return report;
}
