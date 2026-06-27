/**
 * Shared, db-free helpers for the `round` CLI command registry. RELATIVE
 * imports throughout (tsx does not resolve the "@/" alias at runtime).
 */
export type Flags = Record<string, string | boolean>;

export function str(v: string | boolean | undefined): string | undefined {
  return typeof v === "string" ? v : undefined;
}
export function num(v: string | boolean | undefined): number | undefined {
  const s = str(v);
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
export function out(s = ""): void {
  process.stdout.write(`${s}\n`);
}

/** Left-justify `s` to width `w` (truncating with an ellipsis if too long). */
export function pad(s: string, w: number): string {
  if (s.length >= w) return s.length > w ? `${s.slice(0, w - 2)}… ` : s;
  return s + " ".repeat(w - s.length);
}
