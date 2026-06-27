"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

/**
 * A mono command chip that copies its value to the clipboard on click — the
 * launchpad's tiny client interaction on an otherwise server page (the leaf
 * holds 'use client', per the RSC boundary). Used for both the `/slash` command
 * and the `round ...` CLI line. Swaps the copy icon for a check for ~1.2s;
 * motion-safe (opacity/scale only), focusable, labelled.
 */
export function CopyCommand({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function copy() {
    void copyToClipboard(value).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1200);
    });
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copy command"
      className={cn(
        "group inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 font-mono text-xs text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
    >
      <span className="truncate">{value}</span>
      <span className="relative size-3.5 shrink-0 text-muted-foreground">
        <Copy
          className={cn(
            "absolute inset-0 size-3.5 motion-safe:transition motion-safe:duration-150",
            copied ? "motion-safe:scale-75 opacity-0" : "opacity-100",
          )}
        />
        <Check
          className={cn(
            "absolute inset-0 size-3.5 text-primary motion-safe:transition motion-safe:duration-150",
            copied ? "opacity-100" : "motion-safe:scale-75 opacity-0",
          )}
        />
      </span>
    </button>
  );
}
