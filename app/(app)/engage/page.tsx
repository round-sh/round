import { EngageClient } from "@/components/engage/engage-client";
import { buildEngageData } from "@/lib/engage/feed";

/**
 * Engage — the curated X briefing wired to the CRM. Server component: it reads
 * the cached feed tables (no network), shapes serializable DTOs, and hands them
 * to the client shell. Always dynamic so it reflects the latest sync + state.
 */
export const dynamic = "force-dynamic";

export default function EngagePage() {
  return <EngageClient data={buildEngageData()} />;
}
