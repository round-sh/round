import { getBranding } from "@/lib/branding";

import { BrandingEditor } from "./branding-editor";

/**
 * Settings → Branding. Lets a fork rename the running app (display name,
 * tagline, git author, logo) without touching code — saved to
 * ~/.round/branding.json and merged over the compile-time defaults. Build-time
 * identity (bundle id, installer name) is shown read-only; those change via
 * `pnpm fork-setup`. Dynamic so a save round-trips cleanly.
 */
export const dynamic = "force-dynamic";

export default function BrandingPage() {
  return <BrandingEditor initial={getBranding()} />;
}
