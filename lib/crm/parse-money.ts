/**
 * Parse a loose money string into whole dollars.
 * "$500k" → 500000, "1.5m" → 1500000, "250,000" → 250000.
 * Returns null when the string can't be read as an amount.
 */
export function parseDollars(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const m = cleaned.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!m) return null;
  const base = Number(m[1]);
  const mult = m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1;
  return Math.round(base * mult);
}
