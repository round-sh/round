"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check } from "lucide-react";

import { Input } from "@/components/ui/input";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Shared detail-sheet primitives, factored out so every tab speaks one idiom:
 * the section label, the click-to-edit field, the value-change accent pulse,
 * and the auto-dismissing success toast. Pure client (no server imports), so
 * any tab can use these without dragging the workspace DB into the bundle.
 */

/** The one section-label idiom — sentence-case, text-xs, muted. */
export function FieldLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("text-xs font-medium text-muted-foreground", className)}>
      {children}
    </p>
  );
}

/**
 * A one-shot accent ring pulse on the wrapped value — the "this just changed"
 * cue. Bump `pulseKey` (e.g. a save counter) to replay it; opacity rides 0→1→0
 * over ~600ms. Gated motion-safe via the global MotionConfig, so reduced-motion
 * users get no flash, just the settled value.
 */
export function AccentPulse({
  pulseKey,
  children,
  className,
}: {
  pulseKey: number;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex rounded-md", className)}>
      {children}
      {pulseKey > 0 && (
        <motion.span
          key={pulseKey}
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 0.6, times: [0, 0.35, 1] }}
          className="pointer-events-none absolute -inset-1 rounded-md ring-1 ring-primary/40"
        />
      )}
    </span>
  );
}

/**
 * Auto-dismissing success line with a Check micro-bounce. Renders nothing when
 * `message` is null; otherwise it shows for ~2.2s then calls `onDismiss`. The
 * timeout is cleared on message change / unmount so stale setState can't fire.
 */
export function SuccessToast({
  message,
  onDismiss,
  className,
}: {
  message: string | null;
  onDismiss: () => void;
  className?: string;
}) {
  useEffect(() => {
    if (message == null) return;
    const t = setTimeout(onDismiss, 2200);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  return (
    <AnimatePresence>
      {message != null && (
        <motion.p
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={spring.gentle}
          className={cn(
            "flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300",
            className,
          )}
        >
          <motion.span
            // Two keyframes only — a spring overshoots on its own, so it gives
            // the same bounce as [0.6,1.1,1] would; springs reject 3+ keyframes.
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={spring.gentle}
            className="flex"
          >
            <Check className="size-3.5" />
          </motion.span>
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/**
 * The click-to-edit pattern shared by the fund-card facts and the next action:
 * a button showing the value (or a muted placeholder) swaps to an Input on
 * click; Enter / Cmd+Enter commits, Esc cancels, blur commits. On a real change
 * it fires `onSave` and replays the accent pulse around the value, so every
 * edit across the sheet has identical keyboard behavior and the same success cue.
 */
export function InlineEdit({
  value,
  placeholder = "Add…",
  onSave,
  variant = "text",
  inputClassName,
  buttonClassName,
  "aria-label": ariaLabel,
}: {
  value: string | null | undefined;
  placeholder?: string;
  onSave: (value: string) => void;
  /** "text" → inline fact; "dashed" → the bordered next-action box. */
  variant?: "text" | "dashed";
  inputClassName?: string;
  buttonClassName?: string;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  // Esc unmounts the Input, whose blur would otherwise re-run the save with the
  // typed draft (Esc would silently save); Enter+blur would save twice. This
  // guard makes only the FIRST resolution per edit act; it resets on edit start.
  const resolvedRef = useRef(false);

  function finish(save: boolean) {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    const text = draft;
    setDraft(null);
    if (save && text != null && text.trim() !== (value ?? "").trim()) {
      onSave(text);
      setPulseKey((k) => k + 1);
    }
  }

  if (draft != null) {
    return (
      <Input
        autoFocus
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          // Enter commits; Esc cancels. stopPropagation on Esc so the sheet's
          // triage keys / Radix don't also act on it. The resolvedRef guard
          // stops the unmount blur from committing/double-committing.
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
          }
        }}
        className={cn(
          variant === "dashed" ? "h-8 text-sm" : "h-7 text-sm",
          inputClassName,
        )}
      />
    );
  }

  return (
    <AccentPulse pulseKey={pulseKey}>
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => {
          resolvedRef.current = false;
          setDraft(value ?? "");
        }}
        className={cn(
          "text-left text-sm text-foreground transition-colors",
          variant === "dashed"
            ? "w-full rounded-md border border-dashed px-2.5 py-1.5 hover:border-foreground/30"
            : "-mx-1 rounded px-1 py-0.5 hover:bg-muted/60",
          buttonClassName,
        )}
      >
        {value || <span className="text-muted-foreground/70">{placeholder}</span>}
      </button>
    </AccentPulse>
  );
}
