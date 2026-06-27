import { readFileSync } from "node:fs";

import { z } from "zod";

import { computeHunks, mergeAcceptedHunks } from "../../patch";
import { writeWorkspaceFileSync } from "../../../workspace/file-io";
import { resolveInsideRoot } from "../../../workspace/safe-path";
import type { FilesPatchPayload, ProposalHandler } from "../types";

/**
 * `files.patch` — a free-form file edit captured from the Claude Code hook
 * before it hit disk. With `acceptedHunkIndices` the file is rebuilt from
 * `baseContent` applying only the founder-accepted hunks; without it the full
 * `proposedContent` is written (accept-all / CLI --yes). Refuses to write if the
 * file changed since capture (drift), so a stale base can't clobber newer content.
 */

const FilesPatchSchema = z.object({
  path: z.string().min(1),
  baseContent: z.string(),
  proposedContent: z.string(),
  binary: z.boolean().optional(),
});

function applyFilesPatch(payload: FilesPatchPayload, acceptedHunkIndices?: number[]): string {
  const { path, baseContent, proposedContent } = payload;

  const resolved = resolveInsideRoot(path);
  if (!resolved) throw new Error(`files.patch: path is outside the workspace (${path}).`);

  let current = "";
  try {
    current = readFileSync(resolved.abs, "utf8");
  } catch {
    current = ""; // missing file = new write; base should be "" too
  }
  if (current !== baseContent) {
    throw new Error(
      "This file changed since the edit was proposed. Discard it and ask the agent to redo the edit.",
    );
  }

  const hunks = computeHunks(baseContent, proposedContent);
  let finalContent: string;
  let appliedCount: number;
  if (!acceptedHunkIndices) {
    finalContent = proposedContent;
    appliedCount = hunks.length;
  } else {
    const accepted = hunks.map((_, i) => acceptedHunkIndices.includes(i));
    finalContent = mergeAcceptedHunks(baseContent, hunks, accepted);
    appliedCount = accepted.filter(Boolean).length;
  }

  const res = writeWorkspaceFileSync(path, finalContent);
  if (!res.ok) throw new Error(res.error);
  return `Wrote ${path} (${res.size} bytes, ${appliedCount}/${hunks.length} hunks).`;
}

export const filesPatchHandler: ProposalHandler<FilesPatchPayload> = {
  kind: "files.patch",
  label: "File edit",
  schema: FilesPatchSchema,
  apply: (p, ctx) => applyFilesPatch(p, ctx.overrides?.acceptedHunkIndices),
  dedupeKey: (p) => JSON.stringify([p.path, p.proposedContent]),
  provenance: () => "claude",
};
