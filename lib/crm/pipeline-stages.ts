import { asc } from "drizzle-orm";

import { db } from "../../db";
import { pipelineStages, type PipelineStage } from "../../db/schema";
import { DEFAULT_STAGE_GROUPS, type StageGroup } from "./stages";

/**
 * Server-side accessor for the founder-editable kanban columns. Lazily seeds
 * `pipeline_stages` from DEFAULT_STAGE_GROUPS on first read so both fresh and
 * pre-existing workspaces get the standard funnel without a scaffold change.
 */

function parseRow(row: PipelineStage): StageGroup {
  let statuses: string[] = [];
  try {
    const parsed = JSON.parse(row.statuses);
    if (Array.isArray(parsed)) statuses = parsed.filter((s): s is string => typeof s === "string");
  } catch {
    /* malformed JSON → empty column, never a crash */
  }
  return { id: row.id, label: row.label, statuses, sortOrder: row.sortOrder, collapsed: row.collapsed };
}

export function getStageGroups(): StageGroup[] {
  const read = () =>
    db
      .select()
      .from(pipelineStages)
      .orderBy(asc(pipelineStages.sortOrder), asc(pipelineStages.id))
      .all();

  let rows = read();
  if (rows.length === 0) {
    db.insert(pipelineStages)
      .values(
        DEFAULT_STAGE_GROUPS.map((g, i) => ({
          label: g.label,
          statuses: JSON.stringify(g.statuses),
          sortOrder: i,
          collapsed: g.collapsed,
        })),
      )
      .run();
    rows = read();
  }
  return rows.map(parseRow);
}

/** Every status any column knows about (canonical + founder-added columns). */
export function knownStatuses(groups: StageGroup[]): Set<string> {
  return new Set(groups.flatMap((g) => g.statuses));
}
