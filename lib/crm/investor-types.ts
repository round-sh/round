/**
 * Canonical investor-type vocabulary for the CRM. Client-safe (no node imports):
 * the add-investor dialog, the "All types" filter, and the server write paths
 * all import from here, so the vocabulary can't drift between UI and storage.
 *
 * The `investors.type` column is free text in the schema (older data, hand edits,
 * imports), but every write should funnel through `normalizeInvestorType` — that
 * keeps the filter a short, clean list instead of sprouting a fresh entry for
 * every "Angel (Vercel CEO)" / "Fund (Regional)" variant.
 */

/** The canonical types offered in the UI and matched against on normalize. */
export const INVESTOR_TYPES = [
  "Fund",
  "Angel",
  "Angel Group",
  "Accelerator",
  "Strategic / CVC",
] as const;

export type InvestorType = (typeof INVESTOR_TYPES)[number];

/**
 * Known non-canonical strings → canonical, keyed lowercase. Trailing
 * parentheticals are stripped before lookup, so "Angel (Mercury CEO)" never
 * needs an entry here — only genuinely different spellings/groupings do.
 */
const ALIASES: Record<string, InvestorType> = {
  "angel investor": "Angel",
  studio: "Fund",
  "studio / fund": "Fund",
  "fund / studio": "Fund",
  "accelerator / fund": "Accelerator",
  "fund / accelerator": "Accelerator",
  "fund + community": "Fund",
  program: "Accelerator",
  cvc: "Strategic / CVC",
  "strategic/cvc": "Strategic / CVC",
  strategic: "Strategic / CVC",
  vc: "Fund",
};

/**
 * Collapse a raw type string to the canonical vocabulary: strip any
 * parenthetical (the entity-name noise — "Angel (Vercel CEO)" → "Angel"),
 * resolve known aliases, and match canonical values case-insensitively. An
 * unknown-but-clean value is kept as-is (whitespace-collapsed) so we never
 * silently drop a meaningful custom type; null/blank in → null out.
 */
export function normalizeInvestorType(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const base = raw
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return null;
  const lower = base.toLowerCase();
  const canonical = INVESTOR_TYPES.find((t) => t.toLowerCase() === lower);
  if (canonical) return canonical;
  return ALIASES[lower] ?? base;
}

/**
 * The descriptor hidden inside a parenthetical — "Angel (Vercel CEO)" →
 * "Vercel CEO" — or null when there isn't one. Lets the one-time migration
 * rescue this context into `about` rather than discard it on normalize.
 */
export function investorTypeDescriptor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = raw.match(/\(([^)]+)\)/);
  return match ? match[1].trim() || null : null;
}
