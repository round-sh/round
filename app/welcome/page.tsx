import { redirect } from "next/navigation";

import { WorkspaceGate } from "@/components/workspace/workspace-gate";
import { hasActiveWorkspace, listWorkspaces } from "@/lib/workspace/actions";

export const dynamic = "force-dynamic";

export default async function WelcomePage() {
  if (await hasActiveWorkspace()) {
    redirect("/overview");
  }
  const workspaces = await listWorkspaces();
  return <WorkspaceGate workspaces={workspaces} />;
}
