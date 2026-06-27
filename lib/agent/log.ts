import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { ws } from "../workspace/paths";

/**
 * One line in the workspace agent log (`<ws>/.round/agent-log.jsonl`). Every
 * proposed/applied/rejected mutation the agent makes is appended here as a
 * single JSON line so the founder has a human-readable, append-only audit trail
 * that lives next to (and survives independently of) the SQLite approval queue.
 */
export type AgentLogEntry = {
  ts: string; // ISO-8601, stamped at append time
  kind: string; // e.g. 'investors.update'
  summary: string;
  filesRead?: string[];
  filesChanged?: string[];
  status: "proposed" | "applied" | "rejected";
  result?: string;
};

/** Append one entry to the workspace agent log, creating the file (and its
 * parent `.round/` dir) if needed. `ts` is stamped here, ignoring any caller value. */
export function appendAgentLog(entry: Omit<AgentLogEntry, "ts"> & { ts?: string }): void {
  const line: AgentLogEntry = { ...entry, ts: new Date().toISOString() };
  const file = ws.agentLog();
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}

/**
 * Read the workspace agent log newest-first for the Activity timeline. Parses
 * each JSONL line best-effort (skipping any that don't parse), tolerates a
 * missing file (returns `[]`), and caps to `limit` most-recent entries. This is
 * the reader side of `appendAgentLog` — the audit trail the Approvals page
 * surfaces as receipts after the fact.
 */
export function readAgentLog(limit = 50): AgentLogEntry[] {
  let raw: string;
  try {
    raw = readFileSync(ws.agentLog(), "utf8");
  } catch {
    return []; // no log yet (fresh workspace) — nothing to show
  }
  const entries: AgentLogEntry[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const e = JSON.parse(trimmed) as AgentLogEntry;
      if (e && typeof e.ts === "string" && typeof e.kind === "string") entries.push(e);
    } catch {
      /* skip unparseable line */
    }
  }
  return entries.reverse().slice(0, limit);
}
