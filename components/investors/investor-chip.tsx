"use client";

import * as React from "react";
import { X } from "lucide-react";

import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { cn } from "@/lib/utils";

/**
 * A compact investor pill: avatar + name. Used wherever a check is linked to a
 * real CRM investor. Optionally clickable (open the detail sheet) and/or
 * removable (unlink the check). Renders as a button when `onClick` is set and a
 * plain span otherwise, so it stays valid inside other interactive rows.
 */
export function InvestorChip({
  name,
  logoSrc,
  onClick,
  onRemove,
  className,
}: {
  name: string;
  logoSrc?: string | null;
  /** Opens the investor's CRM sheet. Absent → non-interactive pill. */
  onClick?: () => void;
  /** Unlinks the investor (renders a trailing X). Absent → no remove control. */
  onRemove?: () => void;
  className?: string;
}) {
  const base =
    "inline-flex max-w-full items-center gap-1.5 rounded-full border bg-muted/40 py-0.5 pl-1 pr-2 text-sm";
  const body = (
    <>
      <InvestorAvatarClient name={name} logoSrc={logoSrc} />
      <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
    </>
  );

  const inner = onClick ? (
    <button
      type="button"
      onClick={onClick}
      title={`Open ${name} in the CRM`}
      className={cn(
        base,
        "transition-colors hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {body}
    </button>
  ) : (
    <span className={cn(base, className)}>{body}</span>
  );

  if (!onRemove) return inner;

  return (
    <span className="inline-flex max-w-full items-center gap-1">
      {inner}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Unlink ${name}`}
        title="Unlink investor"
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" />
      </button>
    </span>
  );
}
