/**
 * Shared pipeline stage/status vocabulary for the CRM. Client-safe: no node
 * imports — both server pages and the kanban board import from here.
 *
 * Two layers:
 *  - `STATUSES` — the granular per-investor statuses stored on `investors.status`
 *    (and mirrored to markdown frontmatter / driven by the CLI). These never
 *    change shape under the founder's feet.
 *  - Stage *groups* — the kanban columns. Founder-editable rows in the
 *    `pipeline_stages` table; `DEFAULT_STAGE_GROUPS` is the seed. Each group
 *    owns an ordered list of statuses; dropping a card on a group assigns the
 *    group's first status.
 */

/** Canonical pipeline statuses, in funnel order (matches the schema comment). */
export const STATUSES = [
  "Not started",
  "Warm path building",
  "Outreach sent",
  "Replied",
  "Meeting set",
  "Met",
  "Diligence",
  "Term sheet",
  "Committed",
  "Passed",
  "On hold",
] as const;

export type Status = (typeof STATUSES)[number];

/** Statuses that live in the collapsed "parked" tray rather than a column. */
export const PARKED_STATUSES = ["Passed", "On hold"] as const;

/**
 * Funnel bands shared by the Tasks board (impact ordering, completion
 * celebration, suggestion filtering). Defined once here so a status rename
 * can't silently desync the board from this vocabulary.
 */
// A task tied to a live conversation — these "move the raise".
export const ENGAGED_STATUSES = new Set<string>([
  "Replied",
  "Meeting set",
  "Met",
  "Diligence",
  "Term sheet",
  "Committed",
]);
// Late-funnel — dollars are close; completing a task here earns a celebration.
export const ADVANCED_STATUSES = new Set<string>(["Diligence", "Term sheet", "Committed"]);

/**
 * The funnel ladder from highest-leverage (closest to a wire) to parked, used to
 * order the Tasks board's "By stage" grouping. Owned here so a status rename
 * can't desync the board's column order from this vocabulary. (The numeric
 * weights in task-impact.ts STAGE_IMPACT are intentionally tuned, not derived
 * from this order — "Passed"/"On hold" sit late here but score at the floor —
 * so they stay separate by design; this is purely the display order.)
 */
export const STAGE_LADDER = [
  "Term sheet",
  "Committed",
  "Diligence",
  "Met",
  "Meeting set",
  "Replied",
  "Outreach sent",
  "Warm path building",
  "Not started",
  "On hold",
  "Passed",
] as const;

/** Shape of a kanban column (a `pipeline_stages` row, statuses parsed). */
export type StageGroup = {
  id: number;
  label: string;
  statuses: string[];
  sortOrder: number;
  collapsed: boolean;
};

/** Seed columns for a fresh (or pre-existing) workspace. */
export const DEFAULT_STAGE_GROUPS: Array<Pick<StageGroup, "label" | "statuses" | "collapsed">> = [
  { label: "Sourced", statuses: ["Not started", "Warm path building"], collapsed: false },
  { label: "Contacted", statuses: ["Outreach sent"], collapsed: false },
  { label: "In conversation", statuses: ["Replied", "Meeting set", "Met"], collapsed: false },
  { label: "Diligence", statuses: ["Diligence"], collapsed: false },
  { label: "Term sheet", statuses: ["Term sheet"], collapsed: false },
  { label: "Committed", statuses: ["Committed"], collapsed: false },
  { label: "Parked", statuses: ["Passed", "On hold"], collapsed: true },
];

/**
 * The group a status belongs to. Unknown statuses (hand-edited frontmatter,
 * older data) fall back to the first non-collapsed group so no card vanishes.
 */
export function groupForStatus(groups: StageGroup[], status: string): StageGroup {
  const hit = groups.find((g) => g.statuses.includes(status));
  if (hit) return hit;
  return groups.find((g) => !g.collapsed) ?? groups[0];
}

/** The status a card takes when dropped on a group (its first status). */
export function defaultStatusForGroup(group: StageGroup): string {
  return group.statuses[0] ?? group.label;
}

/** Pill styles per status (extracted from the investors table page). */
export const STATUS_STYLES: Record<string, string> = {
  "Not started": "border text-muted-foreground",
  "Warm path building": "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  "Outreach sent": "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  Replied: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "Meeting set": "border-primary/40 bg-primary/10 text-primary",
  Met: "border-primary/40 bg-primary/10 text-primary",
  Diligence: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "Term sheet": "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  Committed: "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  Passed: "border-rose-500/30 bg-rose-500/5 text-rose-700/70 dark:text-rose-300/70",
  "On hold": "border text-muted-foreground/70",
};

export const FALLBACK_STATUS_STYLE = "border text-muted-foreground";

/** Tier chip styles (extracted from the investors table page). */
export const TIER_STYLES: Record<string, string> = {
  A: "bg-primary/15 text-primary",
  B: "bg-accent/40 text-accent-foreground",
  C: "bg-muted text-muted-foreground",
  "—": "border border-dashed text-muted-foreground/60",
};

export const FALLBACK_TIER_STYLE = "bg-muted text-muted-foreground";

/** What the founder can delegate to the agent from a card. */
export type AgentAsk = "intro" | "follow-up" | "diligence-prep";

/** The right delegation for a card's current status (custom statuses → follow-up). */
export function agentAskForStatus(status: string): { ask: AgentAsk; label: string } {
  if (status === "Not started" || status === "Warm path building") {
    return { ask: "intro", label: "Find warm path (agent)" };
  }
  if (status === "Diligence") {
    return { ask: "diligence-prep", label: "Prep data room (agent)" };
  }
  return { ask: "follow-up", label: "Draft follow-up (agent)" };
}

/** Common objection categories offered when a card is dragged to Passed. */
export const OBJECTION_CATEGORIES = [
  "Too early",
  "Market size",
  "Competition",
  "Traction",
  "Team",
  "Valuation",
  "Outside thesis",
  "Other",
] as const;
