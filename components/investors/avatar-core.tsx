/**
 * Client-safe half of the investor avatar: monogram math + the presentational
 * chip. The server wrapper (investor-avatar.tsx) verifies the cached logo file
 * on disk and passes a resolved `logoSrc` down; client surfaces (the kanban
 * board) receive `logoSrc` pre-resolved in their card DTOs.
 */

// Generic suffix tokens that carry no identity ("Zero Prime Ventures" → "Zero Prime").
const STOPWORDS = new Set([
  "ventures",
  "venture",
  "capital",
  "vc",
  "partners",
  "fund",
  "funds",
  "labs",
  "group",
  "co",
  "company",
  "management",
  "investments",
  "angels",
]);

/** Two-letter mark for an investor without a logo: "Zero Prime Ventures" → "ZP". */
export function monogram(name: string): string {
  const tokens = name.trim().split(/\s+/);
  const significant = tokens.filter(
    (t) => !STOPWORDS.has(t.toLowerCase().replace(/[^a-z]/gi, "")),
  );
  const base = significant.length > 0 ? significant : tokens;
  if (base.length >= 2) return (base[0][0] + base[1][0]).toUpperCase();
  return base[0].slice(0, 2).toUpperCase();
}

// Muted two-tone chips; index is a stable hash of the name so colors don't
// shuffle between renders or DB re-imports.
const PALETTE = [
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  "bg-lime-500/20 text-lime-700 dark:text-lime-300",
];

export function paletteFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/**
 * Logo image when `logoSrc` is set (already verified on disk), else monogram.
 * `className` overrides the default 20px chip (e.g. the detail sheet header).
 */
export function InvestorAvatarClient({
  name,
  logoSrc,
  className,
}: {
  name: string;
  logoSrc?: string | null;
  className?: string;
}) {
  if (logoSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoSrc}
        alt=""
        width={20}
        height={20}
        className={className ?? "h-5 w-5 shrink-0 rounded-sm object-contain"}
      />
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-semibold ${
        className ?? "h-5 w-5 rounded-sm text-[9px]"
      } ${paletteFor(name)}`}
      aria-hidden
    >
      {monogram(name)}
    </span>
  );
}
