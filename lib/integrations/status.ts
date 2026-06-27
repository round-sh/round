import { count, eq, isNotNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { communications, investorSignals, investors, meetings, xPosts } from "@/db/schema";
import { listPendingProposals } from "@/lib/agent/proposals";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { hasCalcomKey } from "@/lib/calcom/client";
import { hasGranolaKey } from "@/lib/granola/client";
import { hasMatcapKey } from "@/lib/matcap/client";
import { hasExaKey } from "@/lib/signals/exa";
import { hasTwitterKey } from "@/lib/twitter/client";
import { hasMcpServer } from "@/lib/workspace/mcp";

/**
 * Connector status for the Settings → Connectors page. One server-safe pass over
 * the cheap, already-local signals — env-key presence, the workspace `.mcp.json`,
 * and a count + most-recent timestamp per integration in the DB. Deliberately
 * does NOT touch the network: live sync runs only behind the page's buttons (see
 * app/(app)/settings/actions.ts).
 */

export type ConnectorId =
  | "granola"
  | "calcom"
  | "gcal"
  | "matcap"
  | "gmail"
  | "exa"
  | "x"
  | "anthropic";

/**
 * The single, unambiguous lifecycle state the card badges — derived once on the
 * server so the client never recomputes it:
 *   connected      — configured AND has produced data (count > 0)
 *   configured-idle — configured but nothing synced yet (count === 0)
 *   needs-config   — no key present, so it can't run
 *   agent          — managed Claude-side (Gmail); no workspace key to read
 */
export type ConnectorState = "connected" | "configured-idle" | "needs-config" | "agent";

export type ConnectorStatus = {
  id: ConnectorId;
  name: string;
  /** One-line description of what the connector does. */
  blurb: string;
  /** api-key = local key; mcp+api = key plus a registered MCP server; agent = Claude-side. */
  kind: "api-key" | "mcp+api" | "agent";
  /** Key present (Gmail is always false — it has no workspace-readable key). */
  configured: boolean;
  /** Derived lifecycle state for the card badge (see {@link ConnectorState}). */
  state: ConnectorState;
  /** Granola only: the MCP server is registered in `.mcp.json`. */
  mcp?: boolean;
  /** ISO date/timestamp of the most recent activity, or null if none yet. */
  lastUsed: string | null;
  /** Count of synced/derived rows attributable to this connector. */
  count: number;
  /** Singular/plural noun for `count` (e.g. "meeting", "signal"). */
  countNoun: string;
  /** Env var to set when not configured (for the .env.local hint); null for Gmail. */
  envVar: string | null;
};

type Stats = { count: number; lastUsed: string | null };

/** Coerce a possibly-empty aggregate row into the Stats shape. */
function toStats(row: { count: number; lastUsed: string | null } | undefined): Stats {
  return { count: row?.count ?? 0, lastUsed: row?.lastUsed ?? null };
}

/**
 * Count of synced meetings for one source + when the connector last produced
 * data. `lastUsed` is the row's `createdAt` (sync time), NOT the meeting's
 * `date` — the latter is free-text and can sit in the future for upcoming
 * bookings, which would misreport "last used".
 */
function meetingStats(source: "granola" | "calcom" | "gcal" | "matcap"): Stats {
  return toStats(
    db
      .select({ count: count(), lastUsed: sql<string | null>`max(${meetings.createdAt})` })
      .from(meetings)
      .where(eq(meetings.source, source))
      .get(),
  );
}

/**
 * Count + most-recent logged email from one source. Mirrors {@link meetingStats}
 * over the `communications` table — lets the Gmail card report real activity
 * instead of a hard-coded zero. `lastUsed` is the row's `createdAt` (log time),
 * not the message `date` (which can be free-text/backdated).
 */
function communicationStats(source: "gmail" | "matcap"): Stats {
  return toStats(
    db
      .select({ count: count(), lastUsed: sql<string | null>`max(${communications.createdAt})` })
      .from(communications)
      .where(eq(communications.source, source))
      .get(),
  );
}

/**
 * MatCap intro count spans BOTH lanes: a completed first meeting lands in
 * `meetings`, every other touch in `communications`. Summing them keeps the
 * connector card's "intro" total honest after the meeting-vs-communication
 * split. `lastUsed` is the most recent sync across either lane.
 */
function matcapStats(): Stats {
  const m = meetingStats("matcap");
  const c = communicationStats("matcap");
  const lastUsed = [m.lastUsed, c.lastUsed].filter(Boolean).sort().pop() ?? null;
  return { count: m.count + c.count, lastUsed };
}

/** Count + most-recent `fetchedAt` for Exa-sourced investor signals. */
function exaStats(): Stats {
  return toStats(
    db
      .select({ count: count(), lastUsed: sql<string | null>`max(${investorSignals.fetchedAt})` })
      .from(investorSignals)
      .where(eq(investorSignals.source, "exa"))
      .get(),
  );
}

/** Count + most-recent cached X post (Engage / per-investor feeds). */
function xStats(): Stats {
  return toStats(
    db
      .select({ count: count(), lastUsed: sql<string | null>`max(${xPosts.scoredAt})` })
      .from(xPosts)
      .get(),
  );
}

/** Count + most-recent generated digest (Anthropic-powered). */
function anthropicStats(): Stats {
  return toStats(
    db
      .select({ count: count(), lastUsed: sql<string | null>`max(${investors.signalsDigestAt})` })
      .from(investors)
      .where(isNotNull(investors.signalsDigest))
      .get(),
  );
}

/**
 * Collapse (kind, configured, count) into the single badge state. Agent
 * connectors are always `agent`; everything else is connected / idle / needs
 * setup by whether a key is present and whether it has produced data.
 */
function deriveState(kind: ConnectorStatus["kind"], configured: boolean, count: number): ConnectorState {
  if (kind === "agent") return "agent";
  if (!configured) return "needs-config";
  return count > 0 ? "connected" : "configured-idle";
}

/** Full connector status list for the page, in display order. */
export function getConnectorStatus(): ConnectorStatus[] {
  const granola = meetingStats("granola");
  const calcom = meetingStats("calcom");
  const gcal = meetingStats("gcal");
  const matcap = matcapStats();
  const gmail = communicationStats("gmail");
  const exa = exaStats();
  const x = xStats();
  const anthropic = anthropicStats();

  const granolaCfg = hasGranolaKey();
  const calcomCfg = hasCalcomKey();
  const matcapCfg = hasMatcapKey();
  const exaCfg = hasExaKey();
  const xCfg = hasTwitterKey();
  const anthropicCfg = hasAnthropicKey();

  return [
    {
      id: "granola",
      name: "Granola",
      blurb: "Meeting notes — matched to investors and proposed as logged meetings.",
      kind: "mcp+api",
      configured: granolaCfg,
      state: deriveState("mcp+api", granolaCfg, granola.count),
      mcp: hasMcpServer("granola"),
      lastUsed: granola.lastUsed,
      count: granola.count,
      countNoun: "meeting",
      envVar: "GRANOLA_API_KEY",
    },
    {
      id: "calcom",
      name: "Cal.com",
      blurb: "Bookings — matched to investors and proposed as meetings.",
      kind: "api-key",
      configured: calcomCfg,
      state: deriveState("api-key", calcomCfg, calcom.count),
      lastUsed: calcom.lastUsed,
      count: calcom.count,
      countNoun: "meeting",
      envVar: "CALCOM_API_KEY",
    },
    {
      id: "matcap",
      name: "MatCap",
      blurb: "Advisor intros — warm intros and their progress, folded into your pipeline.",
      kind: "mcp+api",
      configured: matcapCfg,
      state: deriveState("mcp+api", matcapCfg, matcap.count),
      mcp: hasMcpServer("matcap-pipeline"),
      lastUsed: matcap.lastUsed,
      count: matcap.count,
      countNoun: "intro",
      envVar: "MATCAP_API_KEY",
    },
    {
      id: "gcal",
      name: "Google Calendar",
      blurb: "Calendar events — the agent reads them and proposes meetings.",
      kind: "agent",
      configured: false,
      state: "agent",
      lastUsed: gcal.lastUsed,
      count: gcal.count,
      countNoun: "meeting",
      envVar: null,
    },
    {
      id: "gmail",
      name: "Gmail",
      blurb: "Investor threads — the agent reads them and proposes logged emails.",
      kind: "agent",
      configured: false,
      state: "agent",
      lastUsed: gmail.lastUsed,
      count: gmail.count,
      countNoun: "email",
      envVar: null,
    },
    {
      id: "exa",
      name: "Exa",
      blurb: "Web signals — recent news, posts, and fund announcements per investor.",
      kind: "api-key",
      configured: exaCfg,
      state: deriveState("api-key", exaCfg, exa.count),
      lastUsed: exa.lastUsed,
      count: exa.count,
      countNoun: "signal",
      envVar: "EXA_API_KEY",
    },
    {
      id: "x",
      name: "X (Twitter)",
      blurb: "Investor & voices feed — recent posts, ranked and matched to your pipeline.",
      kind: "api-key",
      configured: xCfg,
      state: deriveState("api-key", xCfg, x.count),
      lastUsed: x.lastUsed,
      count: x.count,
      countNoun: "post",
      envVar: "X_API_BEARER_TOKEN",
    },
    {
      id: "anthropic",
      name: "Anthropic",
      blurb: "Synthesis — talking points, fit, and signal digests.",
      kind: "api-key",
      configured: anthropicCfg,
      state: deriveState("api-key", anthropicCfg, anthropic.count),
      lastUsed: anthropic.lastUsed,
      count: anthropic.count,
      countNoun: "digest",
      envVar: "ANTHROPIC_API_KEY",
    },
  ];
}

/** Provenance tags that originate from a connector sync (vs. Claude file edits). */
const CONNECTOR_PROVENANCE = new Set(["granola", "calcom", "gcal", "matcap", "gmail", "exa"]);

/**
 * Count of pending proposals that a connector fed into the approval queue —
 * meeting.create rows from a Granola/Cal.com sync and enrichment writes from Exa.
 * Mirrors `provenanceFor` in lib/agent/proposals so the two surfaces agree, and
 * stays network-free (one cheap `status = 'pending'` read). This is the single
 * "waiting on you" headline the connectors page leads with.
 */
function pendingFromConnectors(): number {
  let n = 0;
  for (const row of listPendingProposals()) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      continue; // unparseable row — skip rather than miscount
    }
    let source: string | null = null;
    if (row.kind === "meeting.create") {
      source = (payload.meeting as Record<string, unknown> | undefined)?.source as string | null;
    } else if (row.kind === "email.log") {
      source = (payload.email as Record<string, unknown> | undefined)?.source as string | null;
    } else if (row.kind === "investors.update") {
      const patch = payload.patch as Record<string, unknown> | undefined;
      if (patch && ("whyFit" in patch || "sources" in patch || "talkingPoints" in patch)) source = "exa";
    }
    if (source && CONNECTOR_PROVENANCE.has(source)) n += 1;
  }
  return n;
}

/** The page payload: the connector list plus the connector-fed pending count. */
export type ConnectorOverview = {
  connectors: ConnectorStatus[];
  /** Pending proposals (Granola/Cal.com/Exa-sourced) waiting in the approval queue. */
  pendingFromConnectors: number;
};

/** One server pass for the page: connector states + the "waiting on you" count. */
export function getConnectorOverview(): ConnectorOverview {
  return {
    connectors: getConnectorStatus(),
    pendingFromConnectors: pendingFromConnectors(),
  };
}
