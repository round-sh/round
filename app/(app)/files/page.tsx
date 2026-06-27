import { join } from "node:path";

import { FileQuestion, FileX2 } from "lucide-react";

import {
  listPendingProposals,
  type FilesPatchPayload,
} from "@/lib/agent/proposals";
import { CopyPathButton } from "@/components/workspace/copy-path-button";
import { DataRoomReadiness } from "@/components/workspace/data-room-readiness";
import { FilePreviewPanel } from "@/components/workspace/file-preview-panel";
import { HeaderSlot } from "@/components/workspace/header-slot";
import { ImagePreview } from "@/components/workspace/image-preview";
import { PdfPreview } from "@/components/workspace/pdf-preview";
import { isImageExt, isMarkdownExt, isPdfExt } from "@/lib/workspace/file-kinds";
import { getActiveWorkspaceInfo } from "@/lib/workspace/actions";
import { getDataRoomStatus } from "@/lib/workspace/dataroom-status";
import { readWorkspaceFile } from "@/lib/workspace/files";
import { resolveInsideRoot } from "@/lib/workspace/safe-path";

import { FileProposalBanner } from "./file-proposal-banner";
import { RevealButton } from "./reveal-button";

/**
 * The pending `files.patch` proposal (if any) whose target is the open file.
 * Path equality is normalized through `resolveInsideRoot` so a proposal stored
 * as "data-room/05-financials/x.md" matches "./data-room/05-financials/x.md".
 */
function pendingPatchFor(openPath: string): { id: number } | null {
  const openRel = resolveInsideRoot(openPath)?.rel;
  if (!openRel) return null;
  for (const row of listPendingProposals()) {
    if (row.kind !== "files.patch") continue;
    try {
      const payload = JSON.parse(row.payload) as FilesPatchPayload;
      if (resolveInsideRoot(payload.path)?.rel === openRel) return { id: row.id };
    } catch {
      /* ignore unparseable rows */
    }
  }
  return null;
}

export const dynamic = "force-dynamic";

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ path?: string }>;
}) {
  const { path } = await searchParams;
  const workspace = await getActiveWorkspaceInfo();

  if (!path) {
    return <DataRoomReadiness status={getDataRoomStatus()} />;
  }

  const preview = await readWorkspaceFile(path);
  const absolutePath = workspace ? join(workspace.path, path) : path;
  const name = preview.path.split("/").pop() ?? preview.path;
  const isImage = preview.kind !== "missing" && isImageExt(preview.path);
  const isPdf = preview.kind !== "missing" && isPdfExt(preview.path);
  const isMarkdown = isMarkdownExt(preview.path);
  const pendingPatch = pendingPatchFor(preview.path);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {/* File metadata + actions live in the app header toolbar, aligned with
          the other utilities — the document gets the whole pane. */}
      <HeaderSlot>
        <span
          className="max-w-56 truncate font-mono text-xs text-muted-foreground"
          title={absolutePath}
        >
          {name}
        </span>
        {preview.kind !== "missing" ? (
          <span className="shrink-0 px-1 text-xs text-muted-foreground tabular-nums">
            {formatBytes(preview.size)}
          </span>
        ) : null}
        <CopyPathButton value={absolutePath} />
        <RevealButton absolutePath={absolutePath} />
      </HeaderSlot>

      {pendingPatch ? (
        <FileProposalBanner proposalId={pendingPatch.id} fileName={name} />
      ) : null}

      {preview.truncated ? (
        <div className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          File is large — showing the first 512 KB (read-only).
        </div>
      ) : null}

      {preview.kind === "missing" ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted/30 px-4 py-16 text-center text-sm text-muted-foreground">
          <FileX2 className="size-6 opacity-60" />
          {preview.error ?? "This file doesn't exist in the workspace."}
        </div>
      ) : isImage ? (
        <ImagePreview relPath={preview.path} />
      ) : isPdf ? (
        <PdfPreview relPath={preview.path} />
      ) : preview.kind === "binary" ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted/30 px-4 py-16 text-center text-sm text-muted-foreground">
          <FileQuestion className="size-6 opacity-60" />
          Binary file — preview not available.
        </div>
      ) : (
        <FilePreviewPanel
          key={preview.path}
          relPath={preview.path}
          initialContent={preview.content ?? ""}
          truncated={!!preview.truncated}
          isMarkdown={isMarkdown}
        />
      )}
    </div>
  );
}
