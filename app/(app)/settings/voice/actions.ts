"use server";

import { revalidatePath } from "next/cache";

import { writeVoiceGuide } from "@/lib/ai/voice";

/** Save the founder's voice & tone guide; it feeds every X draft on the next generate. */
export async function saveVoiceGuide(content: string): Promise<{ ok: boolean; error?: string }> {
  try {
    writeVoiceGuide(content);
    revalidatePath("/settings/voice");
    revalidatePath("/engage");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed." };
  }
}
