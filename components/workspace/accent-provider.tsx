"use client";

import { createContext, useCallback, useContext, useState } from "react";

import {
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  isAccent,
  type Accent,
} from "@/lib/theme/accents";

const AccentContext = createContext<{
  accent: Accent;
  setAccent: (accent: Accent) => void;
}>({ accent: DEFAULT_ACCENT, setAccent: () => {} });

/**
 * Accent-color state, the chromatic sibling of next-themes. The inline script
 * in app/layout.tsx has already stamped data-accent on <html> before first
 * paint, so initial client state reads the DOM; the server renders the
 * default, which is safe because nothing visual depends on accent at SSR time
 * (all accent color flows through CSS variables).
 */
export function AccentProvider({ children }: { children: React.ReactNode }) {
  const [accent, setAccentState] = useState<Accent>(() => {
    if (typeof document === "undefined") return DEFAULT_ACCENT;
    const current = document.documentElement.dataset.accent;
    return isAccent(current) ? current : DEFAULT_ACCENT;
  });

  const setAccent = useCallback((next: Accent) => {
    setAccentState(next);
    // The default accent stays attribute-free so lime needs no CSS block.
    if (next === DEFAULT_ACCENT) delete document.documentElement.dataset.accent;
    else document.documentElement.dataset.accent = next;
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, next);
    } catch {
      // Private mode etc. — the choice just won't persist.
    }
  }, []);

  return (
    <AccentContext.Provider value={{ accent, setAccent }}>{children}</AccentContext.Provider>
  );
}

export function useAccent() {
  return useContext(AccentContext);
}
