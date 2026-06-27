"use server";

import { revalidatePath } from "next/cache";

import { hasCalcomKey } from "@/lib/calcom/client";
import { syncCalcom } from "@/lib/calcom/sync";
import { hasGranolaKey } from "@/lib/granola/client";
import { syncGranola } from "@/lib/granola/sync";
import { setStoredKey } from "@/lib/integrations/keys";
import type { SyncReport } from "@/lib/integrations/report";
import { hasMatcapKey } from "@/lib/matcap/client";
import { syncMatcap } from "@/lib/matcap/sync";

/**
 * Save (or clear, with an empty value) an API key from the connectors page —
 * persisted to ~/.round/keys.json and applied to the running process, so the
 * connector flips to configured without a restart or hand-editing .env.local.
 */
export async function saveConnectorKey(
  envVar: string,
  value: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    setStoredKey(envVar, value);
    revalidatePath("/settings/connectors");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed." };
  }
}

/**
 * Sync server actions for the Settings → Connectors page. Two-step, mirroring
 * the CLI's dry-run-then-live ergonomics: preview returns what WOULD be proposed
 * without writing; run actually files the `meeting.create` proposals into the
 * approval queue. Both are network-heavy (Granola is N+1) so they fire only on a
 * button press, never on page load. The returned SyncReport is plain JSON.
 */

const DEFAULT_SINCE_DAYS = 30;

export async function previewGranolaSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasGranolaKey()) throw new Error("GRANOLA_API_KEY is not set.");
  return syncGranola({ sinceDays, dryRun: true });
}

export async function runGranolaSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasGranolaKey()) throw new Error("GRANOLA_API_KEY is not set.");
  const report = await syncGranola({ sinceDays, dryRun: false });
  revalidatePath("/agent/approvals");
  revalidatePath("/settings/connectors");
  return report;
}

export async function previewMatcapSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasMatcapKey()) throw new Error("MATCAP_API_KEY is not set.");
  return syncMatcap({ sinceDays, dryRun: true });
}

export async function runMatcapSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasMatcapKey()) throw new Error("MATCAP_API_KEY is not set.");
  const report = await syncMatcap({ sinceDays, dryRun: false });
  revalidatePath("/agent/approvals");
  revalidatePath("/settings/connectors");
  return report;
}

export async function previewCalcomSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasCalcomKey()) throw new Error("CALCOM_API_KEY is not set.");
  return syncCalcom({ sinceDays, dryRun: true });
}

export async function runCalcomSync(sinceDays = DEFAULT_SINCE_DAYS): Promise<SyncReport> {
  if (!hasCalcomKey()) throw new Error("CALCOM_API_KEY is not set.");
  const report = await syncCalcom({ sinceDays, dryRun: false });
  revalidatePath("/agent/approvals");
  revalidatePath("/settings/connectors");
  return report;
}
