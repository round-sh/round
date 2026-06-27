"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { monacoThemeName } from "./themes";

/** True when the document root is in dark mode (matches next-themes' .dark class). */
function subscribeDark(onStoreChange: () => void): () => void {
  const root = document.documentElement;
  const observer = new MutationObserver(onStoreChange);
  observer.observe(root, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function getDarkSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getDarkServerSnapshot(): boolean {
  return false;
}

/**
 * Resolved Monaco theme id that tracks next-themes and stays correct on first
 * paint (reads the inline .dark class before hydration completes).
 */
export function useMonacoTheme(): string {
  const { resolvedTheme } = useTheme();
  const domDark = useSyncExternalStore(
    subscribeDark,
    getDarkSnapshot,
    getDarkServerSnapshot,
  );
  const dark = resolvedTheme != null ? resolvedTheme === "dark" : domDark;
  return monacoThemeName(dark);
}
