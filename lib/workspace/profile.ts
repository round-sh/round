import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Relative (not "@/…") so this stays importable from templates.ts on the
// CLI/tsx path, which doesn't resolve the tsconfig "@/*" alias.
import { workspaceRoot } from "./paths";

/**
 * The founder-owned company profile (`company/profile.md`) — one-liner, stage,
 * sector, target raise, etc. Scaffolded as a template; edited in Settings →
 * Company. Read by product-context for grounding and by the onboarding checklist
 * (a filled One-liner marks the "Company profile" step done).
 */
export const PROFILE_REL_PATH = "company/profile.md";

/** The profile's lead section heading — shared by the scaffold template
 * (templates.ts) and the onboarding "filled?" check below so the two can't
 * drift. */
export const ONE_LINER_HEADING = "One-liner";

export function profileFilePath(): string | null {
  const root = workspaceRoot();
  return root ? join(root, PROFILE_REL_PATH) : null;
}

/** The saved profile markdown, or "" when none exists yet. */
export function readCompanyProfile(): string {
  const path = profileFilePath();
  if (!path) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

export function writeCompanyProfile(content: string): void {
  const path = profileFilePath();
  if (!path) throw new Error("No workspace selected — open a workspace to save your company profile.");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

/** True when the profile's One-liner section has real content — the signal the
 * onboarding checklist uses to mark "Company profile" done. */
export function companyProfileHasOneLiner(): boolean {
  const md = readCompanyProfile();
  if (!md) return false;
  const after = md.split(new RegExp(`^##\\s+${ONE_LINER_HEADING}\\s*$`, "im"))[1];
  if (!after) return false;
  return after.split(/^##\s+/m)[0].trim().length > 0;
}
