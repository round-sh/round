"use client";

import { Editor, loader, type BeforeMount, type OnMount } from "@monaco-editor/react";

import { ensureMonacoThemes } from "@/lib/monaco/themes";
import { useMonacoTheme } from "@/lib/monaco/use-monaco-theme";
import { languageFor } from "@/lib/workspace/file-kinds";

// Load Monaco's AMD bundle from /public/monaco/vs so the editor works offline
// inside packaged Electron (no CDN). The copy is staged by scripts/copy-monaco.mjs.
loader.config({ paths: { vs: "/monaco/vs" } });

/**
 * Thin, controlled Monaco wrapper. Save state, the toolbar, and Cmd/Ctrl+S
 * handling live in the parent panel so the same value can drive both the editor
 * and the rendered Markdown preview.
 */
export function FileEditor({
  relPath,
  value,
  onChange,
  readOnly,
  onSave,
}: {
  relPath: string;
  value: string;
  onChange: (next: string) => void;
  readOnly: boolean;
  onSave?: (next: string) => void;
}) {
  const theme = useMonacoTheme();

  const beforeMount: BeforeMount = (monaco) => {
    ensureMonacoThemes(monaco);
  };

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      onSave?.(editor.getValue());
    });
  };

  return (
    <div className="h-full min-h-0 overflow-hidden rounded-md border border-border">
      <Editor
        height="100%"
        path={relPath}
        language={languageFor(relPath)}
        theme={theme}
        value={value}
        onChange={(v) => onChange(v ?? "")}
        beforeMount={beforeMount}
        onMount={onMount}
        options={{
          readOnly,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          tabSize: 2,
          fontSize: 13,
          lineHeight: 21,
          padding: { top: 16, bottom: 24 },
          fontLigatures: true,
          renderWhitespace: "selection",
          automaticLayout: true,
        }}
        loading={
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            Loading editor…
          </div>
        }
      />
    </div>
  );
}
