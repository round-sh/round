import { profileMd } from "@/lib/workspace/templates";
import { readCompanyProfile } from "@/lib/workspace/profile";

import { CompanyEditor } from "./company-editor";

/**
 * Settings → Company. Edits company/profile.md (one-liner, stage, sector, target
 * raise) — the context every draft and the agent are grounded in, and the source
 * the onboarding checklist reads to mark "Company profile" done. Dynamic so a
 * save round-trips cleanly.
 */
export const dynamic = "force-dynamic";

export default function CompanyPage() {
  const saved = readCompanyProfile();
  return <CompanyEditor initial={saved || profileMd("")} hasSaved={Boolean(saved.trim())} />;
}
