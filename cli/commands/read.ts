/**
 * READ commands for the `round` CLI — applied immediately (they only print).
 * Moved verbatim from cli/commands.ts. RELATIVE imports throughout (tsx does
 * not resolve the "@/" alias at runtime); note the extra `../` since this file
 * lives one level deeper than the old cli/commands.ts.
 */
import { readFileSync } from "node:fs";

import { asc } from "drizzle-orm";

import { db } from "../../db";
import {
  dataRoomItems,
  investors,
  objections,
  roundSources,
  scenarios,
  tasks,
} from "../../db/schema";
import { runModel } from "../../lib/round/engine";
import { toScenarioInput } from "../../lib/round/serialize";
import { teamFloorVerdict } from "../../lib/round/select";
import { DEFAULT_TEAM_FLOOR } from "../../lib/round/constants";
import { months, pct, usd, usdCompact } from "../../lib/format";
import { ws } from "../../lib/workspace/paths";
import { DATA_ROOM_SECTIONS } from "../../lib/workspace/paths";

import { out, pad } from "./io";
import type { Command } from "./registry";

/** Pipeline stages that count as "engaged" (mirrors app/(app)/overview/page.tsx). */
const ENGAGED = new Set([
  "Warm path building",
  "Outreach sent",
  "Replied",
  "Meeting set",
  "Met",
  "Diligence",
  "Term sheet",
  "Committed",
]);

/** Company display name from the workspace manifest, best-effort. */
function companyName(): string {
  try {
    const raw = readFileSync(ws.manifest(), "utf8");
    const parsed = JSON.parse(raw) as { company?: string };
    return parsed.company?.trim() || "This company";
  } catch {
    return "This company";
  }
}

function statusCmd(): number {
  const targets = db.select().from(investors).all();
  const sources = db.select().from(roundSources).all();
  const scenarioRows = db.select().from(scenarios).orderBy(asc(scenarios.id)).all();

  out(`round.sh status — ${companyName()}`);
  out("");

  // What you keep — the active (default) scenario.
  const active = scenarioRows.find((r) => r.isDefault) ?? scenarioRows[0];
  if (active) {
    const input = toScenarioInput(active);
    const model = runModel(input);
    const floor = input.teamFloor ?? DEFAULT_TEAM_FLOOR;
    const verdict = teamFloorVerdict(model, floor);
    out(`What you keep · ${active.name}`);
    out(`  Founder % final     ${pct(model.founder.founderPctFinal)}  (fully diluted at exit)`);
    out(
      `  Founding team       ${pct(model.founder.teamPctFinal)}  ` +
        `(${verdict.meets ? "≥" : "<"} ${pct(floor, 0)} floor)`,
    );
    out(`  Runway              ${months(model.useOfFunds.runwayMonths)}  (at current burn)`);
    out(`  Founder stake @exit ${usdCompact(model.founder.founderRetainedValueAtExit)}`);
  } else {
    out("What you keep · no scenario modeled yet.");
  }
  out("");

  // How the raise is filling — the pipeline.
  const targetTotal = sources.reduce((s, r) => s + r.targetAmount, 0);
  const committedTotal = sources.reduce((s, r) => s + r.committedAmount, 0);
  const fillPct = targetTotal > 0 ? Math.round((committedTotal / targetTotal) * 100) : 0;
  const engaged = targets.filter((t) => ENGAGED.has(t.status)).length;
  const committed = targets.filter((t) => t.status === "Committed").length;

  out("How the raise is filling");
  out(`  Committed           ${usd(committedTotal)} of ${usd(targetTotal)} (${fillPct}%)`);
  out(`  Remaining           ${usd(targetTotal - committedTotal)}`);
  out(`  Targets             ${targets.length} (${engaged} engaged)`);
  out(`  Committed investors ${committed}`);
  return 0;
}

function investorsListCmd(): number {
  const rows = db.select().from(investors).all();
  if (rows.length === 0) {
    out("No investors yet.");
    return 0;
  }
  rows.sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || a.id - b.id);

  out(pad("RANK", 5) + pad("TIER", 6) + pad("NAME", 28) + pad("STATUS", 18) + "FIT");
  for (const r of rows) {
    out(
      pad(r.rank != null ? String(r.rank) : "—", 5) +
        pad(r.tier ?? "—", 6) +
        pad(r.name, 28) +
        pad(r.status, 18) +
        (r.fit != null ? String(r.fit) : "—"),
    );
  }
  out("");
  out(`${rows.length} investors.`);
  return 0;
}

function dataroomStatusCmd(): number {
  const rows = db.select().from(dataRoomItems).all();
  out(`Data-room readiness — ${rows.length} items`);
  out("");

  for (const section of DATA_ROOM_SECTIONS) {
    const inSection = rows.filter((r) => r.section === section);
    const ready = inSection.filter((r) => r.readiness === "ready").length;
    const total = inSection.length;
    const summary =
      total === 0 ? "no items" : `${ready}/${total} ready` + readinessBreakdown(inSection);
    out(`  ${pad(section, 16)} ${summary}`);
  }

  const uncategorized = rows.filter((r) => !r.section || !DATA_ROOM_SECTIONS.includes(r.section as never));
  if (uncategorized.length > 0) {
    out(`  ${pad("(unsectioned)", 16)} ${uncategorized.length} items`);
  }
  return 0;
}

function readinessBreakdown(items: { readiness: string }[]): string {
  const counts: Record<string, number> = {};
  for (const it of items) counts[it.readiness] = (counts[it.readiness] ?? 0) + 1;
  const parts = Object.entries(counts)
    .filter(([k]) => k !== "ready")
    .map(([k, v]) => `${v} ${k}`);
  return parts.length ? ` · ${parts.join(", ")}` : "";
}

function tasksListCmd(): number {
  const rows = db.select().from(tasks).all().filter((t) => t.status === "open");
  if (rows.length === 0) {
    out("No open tasks.");
    return 0;
  }
  rows.sort((a, b) => (a.dueAt ?? "~").localeCompare(b.dueAt ?? "~") || a.id - b.id);
  for (const r of rows) {
    const due = r.dueAt ? ` (due ${r.dueAt})` : "";
    const inv = r.investorId != null ? ` [investor #${r.investorId}]` : "";
    out(`  #${r.id}  ${r.text}${inv}${due}`);
  }
  out("");
  out(`${rows.length} open tasks.`);
  return 0;
}

function objectionsListCmd(): number {
  const rows = db.select().from(objections).all();
  if (rows.length === 0) {
    out("No objections recorded.");
    return 0;
  }
  const investorNames = new Map(db.select().from(investors).all().map((i) => [i.id, i.name]));
  rows.sort((a, b) => b.id - a.id);
  for (const r of rows) {
    const who = r.investorId != null ? investorNames.get(r.investorId) ?? `investor #${r.investorId}` : "—";
    const cat = r.category ? ` [${r.category}]` : "";
    out(`  #${r.id}  ${pad(who, 26)}${cat} ${r.detail ?? ""}`);
  }
  out("");
  out(`${rows.length} objections.`);
  return 0;
}

function exportSummaryCmd(): number {
  const name = companyName();
  out(`# ${name} — fundraise summary`);
  out("");

  // Company profile (markdown), if present.
  try {
    const profile = readFileSync(ws.company() + "/profile.md", "utf8").trim();
    if (profile) {
      out(profile);
      out("");
    }
  } catch {
    /* no profile yet */
  }

  // Status block (reuse the read logic above but capture rather than print).
  out("## Status");
  out("");
  statusLines().forEach(out);
  out("");

  // Top next actions = open tasks soonest-due first.
  const openTasks = db
    .select()
    .from(tasks)
    .all()
    .filter((t) => t.status === "open")
    .sort((a, b) => (a.dueAt ?? "~").localeCompare(b.dueAt ?? "~") || a.id - b.id)
    .slice(0, 5);

  out("## Top next actions");
  out("");
  if (openTasks.length === 0) {
    out("_No open tasks._");
  } else {
    for (const t of openTasks) {
      const due = t.dueAt ? ` (due ${t.dueAt})` : "";
      out(`- ${t.text}${due}`);
    }
  }
  return 0;
}

/** Status as plain lines, for embedding in the export summary. */
function statusLines(): string[] {
  const lines: string[] = [];
  const sources = db.select().from(roundSources).all();
  const targets = db.select().from(investors).all();
  const scenarioRows = db.select().from(scenarios).orderBy(asc(scenarios.id)).all();

  const active = scenarioRows.find((r) => r.isDefault) ?? scenarioRows[0];
  if (active) {
    const model = runModel(toScenarioInput(active));
    lines.push(`- Founder % final: ${pct(model.founder.founderPctFinal)}`);
    lines.push(`- Founding team: ${pct(model.founder.teamPctFinal)}`);
    lines.push(`- Runway: ${months(model.useOfFunds.runwayMonths)}`);
  }
  const targetTotal = sources.reduce((s, r) => s + r.targetAmount, 0);
  const committedTotal = sources.reduce((s, r) => s + r.committedAmount, 0);
  const fillPct = targetTotal > 0 ? Math.round((committedTotal / targetTotal) * 100) : 0;
  const committed = targets.filter((t) => t.status === "Committed").length;
  lines.push(`- Committed: ${usd(committedTotal)} of ${usd(targetTotal)} (${fillPct}%)`);
  lines.push(`- Targets: ${targets.length} (${committed} committed)`);
  return lines;
}

export const readCommands: Command[] = [
  { key: "status", run: () => statusCmd() },
  { key: "investors list", run: () => investorsListCmd() },
  { key: "dataroom status", run: () => dataroomStatusCmd() },
  { key: "tasks list", run: () => tasksListCmd() },
  { key: "objections list", run: () => objectionsListCmd() },
  { key: "export summary", run: () => exportSummaryCmd() },
];
