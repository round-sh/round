import { Suspense } from "react";
import { asc } from "drizzle-orm";

import { SkeletonBand, SkeletonStatGrid } from "@/components/skeletons";
import { db } from "@/db";
import { scenarios } from "@/db/schema";
import { RoundHeaderControls } from "@/components/round/round-header-controls";
import { RoundProvider } from "@/components/round/round-provider";
import { HeaderSlot } from "@/components/workspace/header-slot";
import { toScenarioInput } from "@/lib/round/serialize";

import { duplicateScenario, saveScenario } from "../round/actions";

export const dynamic = "force-dynamic";

/**
 * Growth is a top-level section, but its revenue model attaches to the SAME
 * scenario the cap table reads — so it mounts the shared RoundProvider (reusing
 * the round actions) and the scenario picker. Editing a driver here flows to the
 * same `scenarios` row the Round studio uses.
 */
export default function GrowthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<GrowthSkeleton />}>
      <GrowthData>{children}</GrowthData>
    </Suspense>
  );
}

async function GrowthData({ children }: { children: React.ReactNode }) {
  const rows = await db.select().from(scenarios).orderBy(asc(scenarios.id)).all();

  if (rows.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed bg-card/40 p-10">
        <p className="text-sm text-muted-foreground">
          No scenarios yet — run <code className="font-mono">pnpm db:seed:round</code>.
        </p>
      </div>
    );
  }

  const editable = rows.map(toScenarioInput);
  const defaultId = (editable.find((s) => s.isDefault) ?? editable[0]).id;

  return (
    <RoundProvider
      initialScenarios={editable}
      defaultId={defaultId}
      actions={{ saveScenario, duplicateScenario }}
    >
      <HeaderSlot>
        <RoundHeaderControls />
      </HeaderSlot>
      {children}
    </RoundProvider>
  );
}

function GrowthSkeleton() {
  return (
    <>
      <SkeletonStatGrid count={4} />
      <SkeletonBand height="h-80" />
    </>
  );
}
