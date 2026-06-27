/**
 * xterm.js palettes matching the app/globals.css brand tokens, so the terminal
 * blends into the app in either color scheme.
 *
 * Light: the 16 ANSI colors are deliberately dark (and white → gray,
 * brightWhite → ink) so colored output and white-on-dark TUIs (e.g. `claude`)
 * stay legible on the light background.
 *
 * Dark: derived from the `.dark` tokens (Tailwind Neutral surfaces — card
 * #171717, foreground #fafafa) with the ANSI colors lightened so dark-on-dark
 * output stays legible.
 */

import type { ITheme } from "@xterm/xterm";

import { DEFAULT_ACCENT, type Accent } from "@/lib/theme/accents";

export const LIGHT_TERM_THEME: ITheme = {
  background: "#f2f1ed",
  foreground: "#26251e",
  cursor: "#65a30d",
  cursorAccent: "#f2f1ed",
  selectionBackground: "rgba(163, 230, 53, 0.35)",
  black: "#26251e",
  red: "#b3261e",
  green: "#4d5320",
  yellow: "#84953a",
  blue: "#2b5b8c",
  magenta: "#7a3a8c",
  cyan: "#2f7d7a",
  white: "#5b594f",
  brightBlack: "#75736a",
  brightRed: "#d2402f",
  brightGreen: "#67762d",
  brightYellow: "#a3b049",
  brightBlue: "#3a72ad",
  brightMagenta: "#9a4fae",
  brightCyan: "#3a9b97",
  brightWhite: "#26251e",
};

export const DARK_TERM_THEME: ITheme = {
  background: "#171717",
  foreground: "#fafafa",
  cursor: "#a3e635",
  cursorAccent: "#171717",
  selectionBackground: "rgba(163, 230, 53, 0.25)",
  black: "#0a0a0a",
  red: "#d2402f",
  green: "#a3b049",
  yellow: "#d6dca0",
  blue: "#7ba6d4",
  magenta: "#c08ad0",
  cyan: "#7cc4c0",
  white: "#a3a3a3",
  brightBlack: "#737373",
  brightRed: "#e06552",
  brightGreen: "#bcc66f",
  brightYellow: "#eaedce",
  brightBlue: "#9dc0e6",
  brightMagenta: "#d4a8e0",
  brightCyan: "#9ddbd7",
  brightWhite: "#fafafa",
};

/**
 * Brand-colored bits per accent (cursor + selection follow the picker; the
 * ANSI palette stays olive-tuned — those are semantic terminal colors, not
 * brand chrome). cursor = hue-600 on light / hue-400 on dark; selection is
 * the 400 shade with the same alphas the olive theme used.
 */
const ACCENT_TERM: Record<Accent, { c600: string; c400: string }> = {
  lime: { c600: "#65a30d", c400: "#a3e635" },
  green: { c600: "#16a34a", c400: "#4ade80" },
  emerald: { c600: "#059669", c400: "#34d399" },
  teal: { c600: "#0d9488", c400: "#2dd4bf" },
  blue: { c600: "#2563eb", c400: "#60a5fa" },
  violet: { c600: "#7c3aed", c400: "#a78bfa" },
  orange: { c600: "#ea580c", c400: "#fb923c" },
  rose: { c600: "#e11d48", c400: "#fb7185" },
};

function withAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getTermTheme(accent: Accent, dark: boolean): ITheme {
  const base = dark ? DARK_TERM_THEME : LIGHT_TERM_THEME;
  const { c600, c400 } = ACCENT_TERM[accent] ?? ACCENT_TERM[DEFAULT_ACCENT];
  return {
    ...base,
    cursor: dark ? c400 : c600,
    selectionBackground: withAlpha(c400, dark ? 0.25 : 0.35),
  };
}
