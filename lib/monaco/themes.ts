import type { Monaco } from "@monaco-editor/react";

/** Custom Monaco theme ids aligned with app/globals.css surfaces. */
export const MONACO_THEME_LIGHT = "raise-light";
export const MONACO_THEME_DARK = "raise-dark";

let defined = false;

/** Register brand-aligned editor themes once per Monaco loader instance. */
export function ensureMonacoThemes(monaco: Monaco): void {
  if (defined) return;
  defined = true;

  monaco.editor.defineTheme(MONACO_THEME_LIGHT, {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#f2f1ed",
      "editor.foreground": "#26251e",
      "editorLineNumber.foreground": "#75736a",
      "editorLineNumber.activeForeground": "#26251e",
      "editor.selectionBackground": "#d6dca066",
      "editor.inactiveSelectionBackground": "#d6dca044",
      "editorCursor.foreground": "#65a30d",
      "editor.lineHighlightBackground": "#eaedce66",
      "editorWidget.background": "#f2f1ed",
      "editorWidget.border": "#e4e2da",
      "input.background": "#f7f7f4",
      "input.border": "#e4e2da",
      "dropdown.background": "#f2f1ed",
      "dropdown.border": "#e4e2da",
      "list.hoverBackground": "#eaedce88",
      "scrollbarSlider.background": "#c9c7bc88",
      "scrollbarSlider.hoverBackground": "#75736a66",
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_DARK, {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#171717",
      "editor.foreground": "#fafafa",
      "editorLineNumber.foreground": "#a3a3a3",
      "editorLineNumber.activeForeground": "#fafafa",
      "editor.selectionBackground": "#262626cc",
      "editor.inactiveSelectionBackground": "#26262688",
      "editorCursor.foreground": "#84cc16",
      "editor.lineHighlightBackground": "#26262688",
      "editorWidget.background": "#171717",
      "editorWidget.border": "#ffffff1a",
      "input.background": "#0a0a0a",
      "input.border": "#ffffff26",
      "dropdown.background": "#171717",
      "dropdown.border": "#ffffff1a",
      "list.hoverBackground": "#262626",
      "scrollbarSlider.background": "#ffffff26",
      "scrollbarSlider.hoverBackground": "#ffffff40",
    },
  });
}

export function monacoThemeName(dark: boolean): string {
  return dark ? MONACO_THEME_DARK : MONACO_THEME_LIGHT;
}
