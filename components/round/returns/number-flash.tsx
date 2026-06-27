"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A number that briefly flashes the accent color when its value changes, then
 * settles back to its resting color — a quiet recalculation cue for the payout
 * rows and the reconciliation footer. No layout shift: only `color` transitions.
 *
 * The flash is gated behind the `motion-safe:` variant so it's inert under
 * prefers-reduced-motion. `flashKey` drives the change detection (the raw
 * numeric value); `children` is the already-formatted display string.
 */
export function NumberFlash({
  flashKey,
  className,
  children,
}: {
  flashKey: number;
  className?: string;
  children: React.ReactNode;
}) {
  const [flash, setFlash] = React.useState(false);
  const prev = React.useRef(flashKey);

  React.useEffect(() => {
    if (prev.current === flashKey) return;
    prev.current = flashKey;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 200);
    return () => clearTimeout(t);
  }, [flashKey]);

  return (
    <span
      className={cn(
        "transition-colors duration-150 ease-out",
        flash && "motion-safe:text-primary",
        className,
      )}
    >
      {children}
    </span>
  );
}
