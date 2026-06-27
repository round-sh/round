"use client";

import { Code2, Eye, Save } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { writeWorkspaceFile } from "@/lib/workspace/file-actions";
import { cn } from "@/lib/utils";

import { MarkdownPreview } from "./markdown-preview";

/**
 * Monaco is heavy and browser-only — lazy-load the editor module so it stays out
 * of the initial /files chunk, and show a skeleton that mirrors the editor frame
 * (a bordered card, not a spinner) while it loads.
 */
const FileEditor = dynamic(
  () => import("./file-editor").then((m) => m.FileEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-full min-h-0 animate-pulse rounded-md border border-border bg-muted/30" />
    ),
  },
);

type SaveStatus = "idle" | "saving" | "saved" | "error";
type View = "preview" | "markdown";

export function FilePreviewPanel({
  relPath,
  initialContent,
  truncated,
  isMarkdown,
}: {
  relPath: string;
  initialContent: string;
  truncated: boolean;
  isMarkdown: boolean;
}) {
  // Parent remounts on relPath change (key={relPath}), so initial props are the
  // source of truth and we never reset via effects.
  const [value, setValue] = useState(initialContent);
  const [savedContent, setSavedContent] = useState(initialContent);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Markdown opens in the rendered Preview by default; raw editor on demand.
  const [view, setView] = useState<View>(isMarkdown ? "preview" : "markdown");
  const [pending, startTransition] = useTransition();
  const savedTimeout = useRef<number | null>(null);

  const dirty = value !== savedContent;
  const readOnly = truncated;
  const saving = status === "saving" || pending;

  const save = useCallback(
    (next: string) => {
      if (readOnly) return;
      if (next === savedContent) return;
      setStatus("saving");
      setErrorMsg(null);
      startTransition(async () => {
        const result = await writeWorkspaceFile(relPath, next);
        if (result.ok) {
          setSavedContent(next);
          setStatus("saved");
          if (savedTimeout.current != null) {
            window.clearTimeout(savedTimeout.current);
          }
          savedTimeout.current = window.setTimeout(() => {
            setStatus((s) => (s === "saved" ? "idle" : s));
          }, 1500);
        } else {
          setStatus("error");
          setErrorMsg(result.error);
        }
      });
    },
    [readOnly, relPath, savedContent],
  );

  // Cmd/Ctrl+S anywhere on the page while this panel is mounted.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isSave =
        (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === "s";
      if (!isSave) return;
      e.preventDefault();
      save(value);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, value]);

  useEffect(
    () => () => {
      if (savedTimeout.current != null) {
        window.clearTimeout(savedTimeout.current);
      }
    },
    [],
  );

  const statusLabel = (() => {
    if (saving) return "Saving…";
    if (status === "saved") return "Saved";
    if (status === "error") return errorMsg ?? "Save failed";
    if (dirty) return "Unsaved changes";
    return "Up to date";
  })();

  const statusTone = (() => {
    if (status === "error") return "text-destructive";
    if (dirty) return "text-amber-600 dark:text-amber-400";
    return "text-muted-foreground";
  })();

  const showEditor = !isMarkdown || view === "markdown";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {isMarkdown ? (
          <Tabs
            value={view}
            onValueChange={(v) => setView(v as View)}
            className="w-auto"
          >
            <TabsList aria-label="File view">
              <TabsTrigger value="preview" className="px-3">
                <Eye />
                Preview
              </TabsTrigger>
              <TabsTrigger value="markdown" className="px-3">
                <Code2 />
                Markdown
              </TabsTrigger>
            </TabsList>
          </Tabs>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">Editor</span>
        )}

        <div className="flex items-center gap-3">
          <span className={cn("text-xs", statusTone)} aria-live="polite">
            {statusLabel}
          </span>
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            {readOnly ? "Read-only (truncated)" : "Cmd/Ctrl+S to save"}
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => save(value)}
            disabled={readOnly || !dirty || saving}
          >
            <Save className="size-3.5" />
            Save
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {showEditor ? (
          <FileEditor
            relPath={relPath}
            value={value}
            onChange={setValue}
            readOnly={readOnly}
            onSave={save}
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-card">
            <MarkdownPreview content={value} />
          </div>
        )}
      </div>
    </div>
  );
}
