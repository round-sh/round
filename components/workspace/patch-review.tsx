"use client";

import { DiffEditor, loader, type BeforeMount, type DiffOnMount } from "@monaco-editor/react";
import { Check, X } from "lucide-react";
import { useMemo, useRef, useState, useTransition } from "react";

import { approveFilePatch, discardProposal } from "@/app/(app)/agent/actions";
import { Button } from "@/components/ui/button";
import { computeHunks, hunkHeader, mergeAcceptedHunks, type Hunk } from "@/lib/agent/patch";
import { ensureMonacoThemes } from "@/lib/monaco/themes";
import { useMonacoTheme } from "@/lib/monaco/use-monaco-theme";
import { languageFor } from "@/lib/workspace/file-kinds";
import { cn } from "@/lib/utils";

// Same offline Monaco bundle as the editor (see scripts/copy-monaco.mjs).
loader.config({ paths: { vs: "/monaco/vs" } });

const MAX_REVIEW_BYTES = 512 * 1024;

/** +added / −removed line counts for a hunk (rail summary). */
function counts(h: Hunk): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const line of h.lines) {
    if (line[0] === "+") add++;
    else if (line[0] === "-") del++;
  }
  return { add, del };
}

type DiffHandle = Parameters<DiffOnMount>[0];

export function PatchReview({
  proposalId,
  path,
  baseContent,
  proposedContent,
}: {
  proposalId: number;
  path: string;
  baseContent: string;
  proposedContent: string;
}) {
  const hunks = useMemo(
    () => computeHunks(baseContent, proposedContent),
    [baseContent, proposedContent],
  );
  const [accepted, setAccepted] = useState<boolean[]>(() => hunks.map(() => true));
  const [pending, startTransition] = useTransition();
  const diffRef = useRef<DiffHandle | null>(null);
  const theme = useMonacoTheme();

  const beforeMount: BeforeMount = (monaco) => {
    ensureMonacoThemes(monaco);
  };

  // The modified side is the LIVE merged result, so the diff previews exactly
  // what will be written as the founder toggles hunks on and off.
  const merged = useMemo(
    () => mergeAcceptedHunks(baseContent, hunks, accepted),
    [baseContent, hunks, accepted],
  );

  const acceptedIndices = accepted.flatMap((a, i) => (a ? [i] : []));
  // Char length is a fine browser-side proxy for "too big to diff inline".
  const tooLarge =
    proposedContent.length > MAX_REVIEW_BYTES || baseContent.length > MAX_REVIEW_BYTES;

  const onMount: DiffOnMount = (editor) => {
    diffRef.current = editor;
  };

  const jumpTo = (h: Hunk) => {
    const orig = diffRef.current?.getOriginalEditor();
    orig?.revealLineInCenter(Math.max(1, h.oldStart));
  };

  const approve = () =>
    startTransition(async () => {
      await approveFilePatch(proposalId, acceptedIndices);
    });
  const reject = () =>
    startTransition(async () => {
      await discardProposal(proposalId);
    });

  const selectedCount = acceptedIndices.length;

  if (tooLarge) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {path} is large — review it in the file editor. Approving writes the agent&apos;s full
          proposed version.
        </p>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={pending} onClick={approve}>
            <Check /> Approve all
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={reject}>
            <X /> Reject
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {selectedCount} of {hunks.length} change{hunks.length === 1 ? "" : "s"} selected
        </span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={pending} onClick={reject}>
            <X /> Reject
          </Button>
          <Button size="sm" disabled={pending} onClick={approve}>
            <Check /> Approve {selectedCount > 0 ? `${selectedCount}` : "none"}
          </Button>
        </div>
      </div>

      <div className="flex min-h-[55vh] gap-3">
        {/* Hunk rail: pick which changes to keep. */}
        <div className="flex w-56 shrink-0 flex-col gap-1.5 overflow-y-auto">
          {hunks.length === 0 ? (
            <p className="text-xs text-muted-foreground">No changes.</p>
          ) : (
            hunks.map((h, i) => {
              const { add, del } = counts(h);
              const on = accepted[i];
              return (
                <div
                  key={i}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs",
                    on ? "border-border bg-card" : "border-dashed bg-muted/30 opacity-60",
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setAccepted((prev) => prev.map((v, j) => (j === i ? !v : v)))
                    }
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded border",
                      on
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-border text-muted-foreground",
                    )}
                    title={on ? "Keep this change" : "Skip this change"}
                  >
                    {on ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpTo(h)}
                    className="flex min-w-0 flex-1 flex-col items-start text-left"
                  >
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {hunkHeader(h)}
                    </span>
                    <span className="font-mono text-[11px]">
                      <span className="text-emerald-600">+{add}</span>{" "}
                      <span className="text-destructive">−{del}</span>
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Live diff: base → (only the kept changes). */}
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border">
          <DiffEditor
            height="100%"
            language={languageFor(path)}
            theme={theme}
            original={baseContent}
            modified={merged}
            beforeMount={beforeMount}
            onMount={onMount}
            // @monaco-editor/react disposes the text models BEFORE the diff
            // widget on unmount, which makes Monaco throw "TextModel got disposed
            // before DiffEditorWidget model got reset". Keeping the models lets the
            // widget reset its reference first; it's torn down with the editor.
            keepCurrentOriginalModel
            keepCurrentModifiedModel
            options={{
              readOnly: true,
              renderSideBySide: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              fontSize: 13,
              automaticLayout: true,
            }}
            loading={
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Loading diff…
              </div>
            }
          />
        </div>
      </div>
    </div>
  );
}
