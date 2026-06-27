/**
 * SYNC commands for the `round` CLI — read-only network pulls whose resulting
 * writes still propose. Moved verbatim from cli/commands.ts. RELATIVE imports
 * throughout (tsx does not resolve the "@/" alias at runtime); note the extra
 * `../` since this file lives one level deeper than the old cli/commands.ts.
 */
import { desc } from "drizzle-orm";

import { db } from "../../db";
import { investors, xReadUsage } from "../../db/schema";
import { relativeTime } from "../../lib/crm/dates";
import { normalizeHandle } from "../../lib/integrations/match";

import type { SyncReport } from "../../lib/integrations/report";

import { num, out, str } from "./io";
import type { Flags } from "./io";
import type { Command } from "./registry";

/** Parse `--since 14d` (or a bare number of days); undefined when absent. */
export function parseSinceDays(flags: Flags): number | undefined {
  const raw = str(flags.since);
  if (!raw) return undefined;
  const m = raw.match(/^(\d+)\s*d?$/i);
  if (!m) {
    throw new Error(`--since expects a day count like "14d" (got "${raw}").`);
  }
  return Number(m[1]);
}

/** Render a sync report (shared by granola/calcom) and the follow-up hint. */
export function printSyncReport(
  label: string,
  report: import("../../lib/integrations/report").SyncReport,
  dryRun: boolean,
): void {
  const synced =
    report.skippedKnown > 0 ? ` (${report.skippedKnown} already synced or reviewed)` : "";
  out(`${label} sync — scanned ${report.scanned}${synced}`);
  out("");

  for (const item of report.proposed) {
    const verb = dryRun ? "WOULD PROPOSE" : `Proposed #${item.proposalId}`;
    out(`  ${verb}  ${item.date}  "${item.title}"`);
    out(`    → ${item.match.investorName} (${item.match.confidence}: ${item.match.reasons.join("; ")})`);
  }
  for (const item of report.unmatched) {
    out(`  skipped       ${item.date}  "${item.title}" — no CRM match`);
  }

  out("");
  if (dryRun) {
    out(`Dry run: ${report.proposed.length} would be proposed, nothing written.`);
  } else if (report.proposed.length > 0) {
    out(
      `Proposed ${report.proposed.length} meeting(s) — review in the round.sh app ` +
        "(Agent → Approvals).",
    );
  } else {
    out("Nothing new to propose.");
  }
}

/**
 * The connector meeting-syncs (Granola / Cal.com / MatCap) differ only in their
 * key-gate, missing-key message, and sync call — one shape, three configs. The
 * generic runner key-gates, runs the sync, and prints the shared report.
 */
type ConnectorSync = {
  label: string;
  /** Exact stderr text (incl. trailing newline) when the key is absent. */
  missingKeyMessage: string;
  hasKey: () => Promise<boolean>;
  sync: (opts: { sinceDays?: number; dryRun: boolean }, flags: Flags) => Promise<SyncReport>;
};

const CONNECTOR_SYNCS: Record<string, ConnectorSync> = {
  "granola sync": {
    label: "Granola",
    missingKeyMessage: "GRANOLA_API_KEY is not set — add it to .env.local (Granola → Settings → API).\n",
    hasKey: async () => (await import("../../lib/granola/client")).hasGranolaKey(),
    sync: async (opts, flags) =>
      (await import("../../lib/granola/sync")).syncGranola({ ...opts, transcript: Boolean(flags.transcript) }),
  },
  "calcom sync": {
    label: "Cal.com",
    missingKeyMessage:
      "CALCOM_API_KEY is not set — add it to .env.local (app.cal.com → Settings → Developer → API keys).\n",
    hasKey: async () => (await import("../../lib/calcom/client")).hasCalcomKey(),
    sync: async (opts) => (await import("../../lib/calcom/sync")).syncCalcom(opts),
  },
  "matcap sync": {
    label: "MatCap",
    missingKeyMessage:
      "MATCAP_API_KEY is not set — add it to .env.local (find your token in the MatCap dashboard).\n",
    hasKey: async () => (await import("../../lib/matcap/client")).hasMatcapKey(),
    sync: async (opts) => (await import("../../lib/matcap/sync")).syncMatcap(opts),
  },
};

async function runConnectorSync(connector: ConnectorSync, flags: Flags): Promise<number> {
  if (!(await connector.hasKey())) {
    process.stderr.write(connector.missingKeyMessage);
    return 1;
  }
  const dryRun = Boolean(flags["dry-run"]);
  const report = await connector.sync({ sinceDays: parseSinceDays(flags), dryRun }, flags);
  printSyncReport(connector.label, report, dryRun);
  return 0;
}

/** Render the Engage (X) sync report — reads spent, budget, and the top-ranked posts. */
export function printTwitterSyncReport(
  report: import("../../lib/twitter/sync").TwitterSyncReport,
  dryRun: boolean,
): void {
  if (report.skipped) {
    out(`Engage sync — skipped (${report.skipped}).`);
    return;
  }
  out(
    `Engage sync — scanned ${report.scanned} post(s), ${report.reciprocityFound} reciprocity event(s)` +
      `, ${report.judged} judged · reads used ${report.readsUsed}, budget left ${report.budgetRemaining}` +
      (report.truncated ? " (budget hit — stopped early)" : ""),
  );
  out("");
  for (const p of report.topPosts) {
    const who = `${p.name ?? p.handle ?? "?"}${p.handle ? ` @${p.handle}` : ""}${p.isInvestor ? " [investor]" : ""}`;
    const why = p.reasons.length ? `  — ${p.reasons.map((r) => r.label).join(", ")}` : "";
    out(`  ${p.score.toFixed(3)}  ${who}${why}`);
    out(`         ${p.text.replace(/\s+/g, " ").slice(0, 110)}`);
  }
  out("");
  out(
    dryRun
      ? "Dry run: nothing cached; reads counted against the monthly budget."
      : `Cached ${report.scanned} post(s) — the Engage feed reads from here.`,
  );
}

/**
 * The Engage feed's reach is the set of CRM investors with an X handle (that's
 * the virtual list the `from:` search batches). Surface the coverage so a missing
 * handle is never silently dropped — and name the highest-value gaps first.
 */
function printEngageCoverage(): void {
  const rows = db.select().from(investors).all();
  const tracked = rows.filter((r) => normalizeHandle(r.xHandle)).length;
  const missing = rows
    .filter((r) => !normalizeHandle(r.xHandle))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || (a.tier ?? "Z").localeCompare(b.tier ?? "Z"));
  const lastUsage = db
    .select({ at: xReadUsage.lastSyncAt })
    .from(xReadUsage)
    .orderBy(desc(xReadUsage.lastSyncAt))
    .limit(1)
    .get();
  const lastSynced = relativeTime(lastUsage?.at ?? null, new Date());
  out("");
  out(
    `Feed coverage — ${tracked}/${rows.length} investors have an X handle (the feed's virtual list)` +
      (lastSynced ? `; list updated ${lastSynced}.` : "."),
  );
  if (missing.length === 0) return;
  const priority = missing.filter((r) => r.starred || r.tier === "A");
  out(`  ${missing.length} untracked (no handle) — run \`round refresh --run\` to discover them.`);
  if (priority.length > 0) {
    const names = priority
      .slice(0, 8)
      .map((r) => `${r.name}${r.starred ? " ★" : r.tier ? ` (${r.tier})` : ""}`);
    out(`  Priority gaps: ${names.join(", ")}${priority.length > 8 ? ` +${priority.length - 8} more` : ""}`);
  }
}

async function twitterSyncCmd(flags: Flags): Promise<number> {
  const { hasTwitterKey } = await import("../../lib/twitter/client");
  if (!hasTwitterKey()) {
    process.stderr.write(
      "X_API_BEARER_TOKEN is not set — add it to .env.local " +
        "(developer.x.com → your app → Keys and tokens).\n",
    );
    return 1;
  }
  const { syncTwitter } = await import("../../lib/twitter/sync");
  const dryRun = Boolean(flags["dry-run"]);
  const report = await syncTwitter({
    dryRun,
    topics: Boolean(flags.topics),
    budgetOverride: num(flags.budget) ?? undefined,
  });
  printTwitterSyncReport(report, dryRun);
  printEngageCoverage();
  return 0;
}

export const syncCommands: Command[] = [
  ...Object.entries(CONNECTOR_SYNCS).map(
    ([key, connector]): Command => ({ key, run: ({ flags }) => runConnectorSync(connector, flags) }),
  ),
  { key: "twitter sync", run: ({ flags }) => twitterSyncCmd(flags) },
];
