import { withColors } from "@/components/round/colors";
import { pct } from "@/lib/format";
import type { Holder } from "@/lib/round/types";
import { cn } from "@/lib/utils";

/** A single horizontal stacked ownership bar for one stage index. */
export function StageBar({
  holders,
  stage,
  className,
  minLabelPct = 0.06,
}: {
  holders: Holder[];
  stage: number;
  className?: string;
  minLabelPct?: number;
}) {
  const colored = withColors(holders).filter((h) => (h.pct[stage] ?? 0) > 0.0005);
  return (
    <div className={cn("flex h-9 w-full overflow-hidden rounded-md", className)}>
      {colored.map((h) => {
        const p = h.pct[stage] ?? 0;
        const light = ["investor", "esop", "pool", "secondary"].includes(h.kind);
        return (
          <div
            key={h.key}
            className="flex items-center justify-center overflow-hidden whitespace-nowrap text-[11px] font-medium motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out"
            style={{ width: `${p * 100}%`, backgroundColor: h.color, color: light ? "#26251e" : "#f7f7f4" }}
            title={`${h.label} · ${pct(p)}`}
          >
            {p >= minLabelPct ? pct(p, 0) : ""}
          </div>
        );
      })}
    </div>
  );
}

/** Legend mapping holder colors → labels (+ optional value at a stage). */
export function StageLegend({
  holders,
  stage,
  className,
}: {
  holders: Holder[];
  stage?: number;
  className?: string;
}) {
  const colored = withColors(holders).filter((h) => (stage == null ? true : (h.pct[stage] ?? 0) > 0.0005));
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1.5", className)}>
      {colored.map((h) => (
        <li key={h.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: h.color }} />
          {h.label}
          {stage != null ? <span className="tabular-nums text-foreground">{pct(h.pct[stage] ?? 0)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
