import { SectionCard } from "@/components/round/section-card";
import { StatCard } from "@/components/round/stat-card";
import type { DataRoomStatus } from "@/lib/workspace/dataroom-status";

import { DataRoomReadinessRows } from "./data-room-readiness-rows";

/**
 * The /files landing when no file is selected — the data-room cockpit. A
 * StatCard rollup ("5/8 sections ready for diligence") plus a "Diligence
 * readiness" SectionCard over the eight DATA_ROOM_SECTIONS, each row one-click
 * jumping into the tree or firing an agent proposal to draft the missing doc.
 * Answers the founder's 2-second "is my data room ready?" question.
 */
export function DataRoomReadiness({ status }: { status: DataRoomStatus }) {
  const { sections, rollup } = status;
  const complete = rollup.pct >= 100;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-col gap-4 overflow-y-auto py-6">
      <StatCard
        label="Data room"
        value={`${rollup.ready}/${rollup.total} sections`}
        sub="ready for diligence"
        accent={!complete}
      />

      <SectionCard
        title="Diligence readiness"
        description={
          complete
            ? "Every section has at least one document."
            : `${rollup.total - rollup.ready} ${
                rollup.total - rollup.ready === 1 ? "section is" : "sections are"
              } still empty`
        }
        defaultOpen
      >
        <DataRoomReadinessRows sections={sections} />
      </SectionCard>
    </div>
  );
}
