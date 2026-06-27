"use client";

import { ChevronDown } from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/**
 * A titled, collapsible content block — the standard container for every Round
 * section. Collapsed by default so pages read as a scannable outline; the
 * title and chevron toggle, while `action`/`summary` stay interactive outside
 * the trigger (no nested buttons).
 */
export function SectionCard({
  id,
  title,
  description,
  action,
  summary,
  defaultOpen = false,
  open,
  onOpenChange,
  className,
  contentClassName,
  children,
}: {
  id?: string;
  title?: string;
  description?: string;
  /** Interactive control(s) on the right edge of the header. */
  action?: React.ReactNode;
  /** Glanceable figure shown even while collapsed (e.g. a section total). */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state. Omit for the default uncollapsible-by-default behavior. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}) {
  // Without a title there's nothing to collapse against — render statically.
  if (!title) {
    return (
      <section
        id={id}
        className={cn(
          "rounded-xl border bg-card transition-shadow duration-150 ease-out hover:shadow-sm",
          className,
        )}
      >
        <div className={cn("p-5", contentClassName)}>{children}</div>
      </section>
    );
  }

  // Controlled when `open` is supplied; otherwise uncontrolled with defaultOpen —
  // strictly additive so every existing call site keeps its current behavior.
  const collapsibleProps =
    open === undefined ? { defaultOpen } : { open, onOpenChange };

  return (
    <Collapsible {...collapsibleProps} asChild>
      <section
        id={id}
        className={cn(
          "rounded-xl border bg-card transition-shadow duration-150 ease-out hover:shadow-sm",
          className,
        )}
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4">
          <CollapsibleTrigger className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
            <h2 className="font-heading text-[15px] font-normal text-foreground">{title}</h2>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center gap-3">
            {summary}
            {action}
            <CollapsibleTrigger className="group mt-0.5" aria-label={`Toggle ${title}`}>
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
          </div>
        </header>
        <CollapsibleContent>
          <div className={cn("border-t p-5", contentClassName)}>{children}</div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
