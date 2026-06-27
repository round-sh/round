import { existsSync } from "node:fs";
import { join } from "node:path";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * Resolve the workspace-relative `logo` column to a servable URL, verified on
 * disk. Server-only: the logo column is only written after a verified download,
 * and we re-check the file so a missing asset can never produce a broken <img>.
 * Returns null when the logo is absent → callers render the monogram fallback.
 */
export function resolveLogoSrc(logo: string | null): string | null {
  const root = workspaceRoot();
  if (logo && root && existsSync(join(root, logo))) {
    return `/api/files/raw?path=${encodeURIComponent(logo)}`;
  }
  return null;
}

/**
 * Investor logo (cached in the workspace under assets/logos/) with a monogram
 * fallback. Server component — client surfaces use InvestorAvatarClient with a
 * `logoSrc` resolved via resolveLogoSrc().
 */
export function InvestorAvatar({ name, logo }: { name: string; logo: string | null }) {
  return <InvestorAvatarClient name={name} logoSrc={resolveLogoSrc(logo)} />;
}
