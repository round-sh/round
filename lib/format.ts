/** Shared formatters for the Round section — consistent money / % / number display. */

/** Now, as an ISO-8601 string (the canonical `updatedAt` / timestamp style). */
export function nowIso(): string {
  return new Date().toISOString();
}

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const num0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** $1,234,567 */
export function usd(value: number): string {
  return usd0.format(value);
}

/** Compact money: $1.2M, $750K, $500. */
export function usdCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return usd0.format(value);
}

/** $1.03 — for share prices. */
export function usdPrice(value: number): string {
  return usd2.format(value);
}

/** 38.1% (one decimal by default). */
export function pct(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

/** 1,234 — grouped whole number (no rounding to integer beyond dropping decimals). */
export function number(value: number): string {
  return num0.format(value);
}

/** 13,333,333 — whole share counts. */
export function shares(value: number): string {
  return num0.format(Math.round(value));
}

/** 23.9× — multiples (MOIC). */
export function multiple(value: number | null): string {
  return value == null ? "—" : `${value.toFixed(1)}×`;
}

/** 18 mo / 13.3 mo — runway in months. */
export function months(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value >= 100 || Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)} mo`;
}
