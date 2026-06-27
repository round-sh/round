import { Suspense } from "react";
import { asc } from "drizzle-orm";

import { SkeletonBand, SkeletonStatGrid } from "@/components/skeletons";
import { db } from "@/db";
import { scenarios } from "@/db/schema";
import { RoundHeaderControls } from "@/components/round/round-header-controls";
import { RoundProvider } from "@/components/round/round-provider";
import { HeaderSlot } from "@/components/workspace/header-slot";
import { toScenarioInput } from "@/lib/round/serialize";

import { duplicateScenario, saveScenario } from "./actions";

export const dynamic = "force-dynamic";

export default function RoundLayout({ children }: { children: React.ReactNode }) {
  // The scenario fetch lives below this Suspense boundary (a layout's own async
  // body is caught by the parent boundary, not its own loading.tsx), so entering
  // the round section shows the tailored shell skeleton while it resolves.
  return (
    <Suspense fallback={<RoundSkeleton />}>
      <RoundData>{children}</RoundData>
    </Suspense>
  );
}

async function RoundData({ children }: { children: React.ReactNode }) {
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

/** Shared shell for the round section: stat strip + a tall content band. */
function RoundSkeleton() {
  return (
    <>
      <SkeletonStatGrid count={4} />
      <SkeletonBand height="h-80" />
    </>
  );
}
