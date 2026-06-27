import { getConnectorOverview } from "@/lib/integrations/status";
import { getActiveWorkspaceInfo } from "@/lib/workspace/actions";

import { ConnectorsClient } from "./connectors-client";

export const dynamic = "force-dynamic";

export default async function ConnectorsPage() {
  const { connectors, pendingFromConnectors } = getConnectorOverview();
  const workspace = await getActiveWorkspaceInfo();
  // `company` can be "" (manifest without a company field), so `||` not `??`.
  return (
    <ConnectorsClient
      connectors={connectors}
      company={workspace?.company || "this workspace"}
      pendingFromConnectors={pendingFromConnectors}
      // A server-stable clock so relative timestamps don't drift per render.
      now={new Date().toISOString()}
    />
  );
}
