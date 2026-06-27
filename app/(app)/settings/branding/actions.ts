"use server";

import { revalidatePath } from "next/cache";

import { type Branding, writeBranding } from "@/lib/branding";

/** Fields a forker can change live from Settings → Branding. Build-time
 * identity (appName, productName, bundleId) is excluded — that's `fork-setup`. */
export type BrandingPatch = Pick<
  Branding,
  "appNameLong" | "tagline" | "gitAuthorName" | "gitAuthorEmail" | "githubRepo" | "logo"
>;

export async function saveBranding(patch: BrandingPatch): Promise<{ ok: boolean; error?: string }> {
  try {
    const clean: BrandingPatch = {
      appNameLong: patch.appNameLong.trim(),
      tagline: patch.tagline.trim(),
      gitAuthorName: patch.gitAuthorName.trim(),
      gitAuthorEmail: patch.gitAuthorEmail.trim(),
      githubRepo: patch.githubRepo.trim(),
      logo: patch.logo?.trim() || null,
    };
    if (!clean.appNameLong) return { ok: false, error: "Display name is required." };
    writeBranding(clean);
    // Branding feeds the root metadata + every generated workspace doc.
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed." };
  }
}
