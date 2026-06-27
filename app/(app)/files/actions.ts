"use server";

import { revalidatePath } from "next/cache";

import {
  applyProposal,
  createProposal,
  rejectProposal,
  type FilesPatchPayload,
} from "@/lib/agent/proposals";
import { DATA_ROOM_SECTIONS } from "@/lib/workspace/paths";

/** The result shape the files surface's proposal buttons consume. */
export type FilesActionResult = { ok: boolean; error?: string };

/** Sentence-case label for a numbered section folder ("05-financials" → "Financials"). */
function sectionLabel(section: string): string {
  const bare = section.replace(/^\d+-/, "");
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

/**
 * Queue a `files.patch` proposal that creates a starter doc for an empty
 * data-room section — propose-only, nothing touches disk until the founder
 * approves it in the document pane. `baseContent` is "" because the file does
 * not exist yet, so applyFilesPatch treats it as a new write.
 */
export async function proposeDataRoomDoc(section: string): Promise<FilesActionResult> {
  if (!DATA_ROOM_SECTIONS.includes(section as (typeof DATA_ROOM_SECTIONS)[number])) {
    return { ok: false, error: `Unknown data-room section "${section}".` };
  }
  const label = sectionLabel(section);
  const path = `data-room/${section}/${section.replace(/^\d+-/, "")}.md`;
  const proposedContent = `# ${label}\n\nDraft this ${label.toLowerCase()} document for the data room.\n`;

  const payload: FilesPatchPayload = {
    path,
    baseContent: "",
    proposedContent,
  };

  try {
    createProposal({
      kind: "files.patch",
      summary: `Draft ${label} for the data room`,
      payload,
      filesChanged: [path],
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  revalidatePath("/files");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/** Approve a pending `files.patch` (accept-all) and refresh the files surface. */
export async function approveFileProposal(id: number): Promise<FilesActionResult> {
  try {
    await applyProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/files");
  revalidatePath("/agent/approvals");
  return { ok: true };
}

/** Dismiss (reject) a pending `files.patch` and refresh the files surface. */
export async function dismissFileProposal(id: number): Promise<FilesActionResult> {
  try {
    rejectProposal(id);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  revalidatePath("/files");
  revalidatePath("/agent/approvals");
  return { ok: true };
}
