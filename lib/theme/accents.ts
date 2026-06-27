/**
 * The curated accent palette behind the header color picker. Each accent maps
 * to a quartet of CSS overrides in app/globals.css (html[data-accent=…]);
 * lime is the baked-in default and has no override block. `swatch` is the
 * Tailwind 500 shade, used only for the picker dots.
 */

export const ACCENTS = [
  { id: "lime", label: "Lime", swatch: "#84cc16" },
  { id: "green", label: "Green", swatch: "#22c55e" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "teal", label: "Teal", swatch: "#14b8a6" },
  { id: "blue", label: "Blue", swatch: "#3b82f6" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6" },
  { id: "orange", label: "Orange", swatch: "#f97316" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
] as const;

export type Accent = (typeof ACCENTS)[number]["id"];

export const DEFAULT_ACCENT: Accent = "lime";

export const ACCENT_STORAGE_KEY = "round:accent";

export function isAccent(value: unknown): value is Accent {
  return ACCENTS.some((a) => a.id === value);
}
