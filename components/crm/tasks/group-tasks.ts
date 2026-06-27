import { type TaskBucket } from "@/lib/crm/dates";
import { ENGAGED_STATUSES as ENGAGED_STAGES, STAGE_LADDER } from "@/lib/crm/stages";

import type { TaskTicket } from "./types";

/** How the board groups open tasks into lanes. */
export type GroupBy = "due" | "investor" | "stage";

/** One lane: a labelled bucket of rows with an open/closed default. */
export type Group = { key: string; label: string; rows: TaskTicket[]; defaultOpen: boolean };

const LANES: { key: TaskBucket; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "later", label: "Later" },
  { key: "none", label: "No due date" },
];

// High → low, for ordering the "By stage" grouping. Owned by lib/crm/stages so a
// status rename can't desync this from the funnel vocabulary.
const STAGE_ORDER: readonly string[] = STAGE_LADDER;

/** Build the lane groups for the active grouping. */
export function buildGroups(openItems: TaskTicket[], groupBy: GroupBy): Group[] {
  if (groupBy === "due") {
    return LANES.map((lane) => ({
      key: lane.key,
      label: lane.label,
      rows: openItems.filter((t) => t.bucket === lane.key),
      defaultOpen: true,
    })).filter((g) => g.rows.length > 0);
  }

  if (groupBy === "investor") {
    const byName = new Map<string, TaskTicket[]>();
    for (const t of openItems) {
      const key = t.investorName ?? "no-investor";
      (byName.get(key) ?? byName.set(key, []).get(key)!).push(t);
    }
    return [...byName.entries()]
      .map(([key, rows]) => ({
        key,
        label: key === "no-investor" ? "No investor" : key,
        rows,
        defaultOpen: true,
        max: Math.max(...rows.map((r) => r.impactScore)),
        noInv: key === "no-investor",
      }))
      .sort((a, b) => (a.noInv ? 1 : b.noInv ? -1 : b.max - a.max))
      .map(({ key, label, rows, defaultOpen }) => ({ key, label, rows, defaultOpen }));
  }

  // stage
  const byStage = new Map<string, TaskTicket[]>();
  for (const t of openItems) {
    const key = t.stageLabel ?? "none";
    (byStage.get(key) ?? byStage.set(key, []).get(key)!).push(t);
  }
  return [...byStage.entries()]
    .map(([key, rows]) => ({
      key,
      label: key === "none" ? "No investor" : key,
      rows,
      defaultOpen: true,
      order: key === "none" ? 99 : STAGE_ORDER.indexOf(key),
    }))
    .sort((a, b) => a.order - b.order)
    .map(({ key, label, rows, defaultOpen }) => ({ key, label, rows, defaultOpen }));
}

/** One quiet stake cue per lane header — answers "is this group worth my time".
 *  Investor: the group's shared impact label. Stage: distinct investor count
 *  (never a dollar sum — tasks share investors). Overdue: how many move the raise. */
export function laneScent(groupBy: GroupBy, g: Group): string | undefined {
  if (groupBy === "investor") return g.rows[0]?.impactLabel ?? undefined;
  if (groupBy === "stage") {
    const n = new Set(g.rows.map((r) => r.investorName).filter(Boolean)).size;
    return `${n} investor${n === 1 ? "" : "s"}`;
  }
  if (g.key === "overdue") {
    const n = g.rows.filter((r) => r.stageLabel && ENGAGED_STAGES.has(r.stageLabel)).length;
    return n > 0 ? `${n} move the round` : undefined;
  }
  return undefined;
}

/** The full board derivation: open/done split, the "Right now" hero (Due mode
 *  only), the lanes, and the flat row-id order keyboard nav and triage walk. */
export type BoardDerivation = {
  openItems: TaskTicket[];
  doneItems: TaskTicket[];
  hero: TaskTicket | null;
  laneItems: TaskTicket[];
  groups: Group[];
  flatIds: number[];
};

export function deriveBoard(items: TaskTicket[], groupBy: GroupBy): BoardDerivation {
  const openItems = items.filter((t) => t.status === "open");
  const doneItems = items.filter((t) => t.status === "done");

  // "Right now" — the top open task by the page's pinned→impact→due order. Only
  // spotlit in Due mode (the other groupings ARE the focus); excluded from lanes
  // there so it lives in one place.
  const hero = groupBy === "due" && openItems.length > 0 ? openItems[0] : null;
  const laneItems = hero ? openItems.filter((t) => t.id !== hero.id) : openItems;

  const groups = buildGroups(laneItems, groupBy);
  const flatIds = groups.flatMap((g) => g.rows.map((r) => r.id));

  return { openItems, doneItems, hero, laneItems, groups, flatIds };
}
