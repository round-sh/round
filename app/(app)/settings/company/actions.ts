"use server";

import { revalidatePath } from "next/cache";

import { commitWorkspace } from "@/lib/workspace/git";
import { workspaceRoot } from "@/lib/workspace/paths";
import { writeCompanyProfile } from "@/lib/workspace/profile";

/** Save the company profile; it grounds every draft and the agent's context. */
export async function saveCompanyProfile(content: string): Promise<{ ok: boolean; error?: string }> {
  try {
    writeCompanyProfile(content);
    const root = workspaceRoot();
    if (root) await commitWorkspace(root, "Update company profile");
    revalidatePath("/settings/company");
    revalidatePath("/overview");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed." };
  }
}
