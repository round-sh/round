import { cn } from "@/lib/utils";

/**
 * One holder line — a color swatch + label on the left, right-aligned figures on
 * the right. The shared primitive behind the SAFE-conversion list (and, later,
 * any legend-style readout) so per-page surfaces stop hand-rolling the same
 * swatch/label/figures markup.
 */
export function HolderRow({
  color,
  label,
  right,
  className,
}: {
  color: string;
  label: string;
  /** Right-aligned figures (already formatted) for this holder. */
  right: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} />
        <span className="truncate text-foreground">{label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-6 tabular-nums">{right}</span>
    </div>
  );
}
