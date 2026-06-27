import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * App-level skeleton blocks — composable loading shapes that mirror the recurring
 * component layouts (page header, stat grid, table, board, list, detail rail,
 * band). Per-route `loading.tsx` files and inline <Suspense> fallbacks compose
 * these so loading states stay consistent and shift-free. All build on the shadcn
 * <Skeleton> primitive (which already respects prefers-reduced-motion).
 */

/** Title + optional right-aligned action buttons — the header row most pages render. */
export function SkeletonPageHeader({
  actions = 2,
  className,
}: {
  actions?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-3.5 w-60" />
      </div>
      {actions > 0 ? (
        <div className="flex shrink-0 items-center gap-2">
          {Array.from({ length: actions }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-24 rounded-lg" />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A single StatCard placeholder (mirrors components/round/stat-card.tsx). */
export function SkeletonStatCard({ className }: { className?: string }) {
  return (
    <div className={cn("rounded-xl border bg-card p-4", className)}>
      <Skeleton className="h-3 w-20" />
      <Skeleton className="mt-3 h-7 w-24" />
      <Skeleton className="mt-2 h-3 w-16" />
    </div>
  );
}

/** Responsive grid of stat cards — same breakpoints as the live stat strips. */
export function SkeletonStatGrid({
  count = 4,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 @sm/panel:grid-cols-2 @3xl/panel:grid-cols-4",
        className,
      )}
    >
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonStatCard key={i} />
      ))}
    </div>
  );
}

/** Header row + body rows — matches the investors table / DataGrid shape. */
export function SkeletonTable({
  rows = 8,
  cols = 6,
  className,
}: {
  rows?: number;
  cols?: number;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      <div className="flex items-center gap-4 border-b px-4 py-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className={cn("h-3.5", i === 0 ? "w-44" : "max-w-28 flex-1")} />
        ))}
      </div>
      <div className="divide-y">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: cols }).map((_, c) => (
              <Skeleton key={c} className={cn("h-4", c === 0 ? "w-44" : "max-w-28 flex-1")} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Horizontal lane/kanban columns, each a header + a stack of cards. */
export function SkeletonBoard({
  columns = 5,
  cards = 3,
  className,
}: {
  columns?: number;
  cards?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-4 overflow-x-auto pb-2", className)}>
      {Array.from({ length: columns }).map((_, c) => (
        <div key={c} className="flex w-72 shrink-0 flex-col gap-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-6 rounded-full" />
          </div>
          {Array.from({ length: cards }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl border bg-card/40" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A vertical stack of card rows — drafts, proposal queue, connector rows, etc. */
export function SkeletonList({
  rows = 5,
  height = "h-20",
  className,
}: {
  rows?: number;
  height?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn(height, "w-full rounded-xl border bg-card/40")} />
      ))}
    </div>
  );
}

/** A narrow right-rail detail block, for list + detail split views. */
export function SkeletonDetailRail({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", className)}>
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-5/6" />
      <Skeleton className="h-3.5 w-4/6" />
      <Skeleton className="mt-2 h-40 w-full rounded-lg" />
    </div>
  );
}

/**
 * A labelled content band that mirrors a section's final height, killing CLS under
 * Suspense. Promoted from overview's local BandSkeleton so every section reuses it.
 */
export function SkeletonBand({
  height = "h-40",
  className,
}: {
  height?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Skeleton className="h-4 w-40" />
      <Skeleton className={cn(height, "w-full rounded-xl border bg-card/40")} />
    </div>
  );
}
