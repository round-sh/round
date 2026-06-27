"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, Circle, Rocket } from "lucide-react";

import { fetchOnboardingStatus } from "@/app/(app)/onboarding-actions";
import type { OnboardingStatus } from "@/lib/onboarding/status";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/**
 * Header setup checklist. A persistent, resumable entry point (not a one-shot
 * wizard): a progress badge that opens the remaining steps, each linking to where
 * it's completed. Completion is computed server-side from real workspace state
 * (lib/onboarding/status.ts) and re-fetched on every navigation, so steps tick
 * off as the founder configures. Collapses to a check at 100%.
 */
export function OnboardingControl() {
  const pathname = usePathname();
  const [status, setStatus] = React.useState<OnboardingStatus | null>(null);
  const [open, setOpen] = React.useState(false);
  const [, start] = React.useTransition();

  const refresh = React.useCallback(() => {
    start(async () => {
      try {
        setStatus(await fetchOnboardingStatus());
      } catch {
        /* keep last-known status */
      }
    });
  }, []);

  // Re-fetch on mount and whenever the route changes.
  React.useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  if (!status) return null;
  const { percent, complete, steps, done, total } = status;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) refresh();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={complete ? "Workspace setup complete" : `Workspace setup ${percent}% complete`}
        >
          <Rocket className={cn("size-4", complete ? "text-primary" : "text-muted-foreground")} />
          {complete ? (
            <Check className="absolute -bottom-1 -right-1 size-3 rounded-full bg-primary p-px text-primary-foreground" />
          ) : (
            <span className="absolute -bottom-1 -right-1 rounded-full bg-primary px-1 text-[9px] font-medium leading-[1.4] text-primary-foreground tabular-nums">
              {percent}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex flex-col gap-2 border-b p-3">
          <div className="flex items-center justify-between">
            <span className="font-heading text-sm font-normal text-foreground">
              {complete ? "Workspace ready" : "Set up your workspace"}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {done}/{total}
            </span>
          </div>
          <Progress value={percent} />
        </div>
        <ul className="flex flex-col py-1">
          {steps.map((s) => (
            <li key={s.id}>
              <Link
                href={s.href}
                onClick={() => setOpen(false)}
                className="flex items-start gap-2.5 px-3 py-2 transition-colors hover:bg-muted"
              >
                {s.done ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/40" />
                )}
                <span className="flex flex-col gap-0.5">
                  <span className={cn("text-sm text-foreground", s.done && "text-muted-foreground line-through")}>
                    {s.label}
                    {s.optional ? (
                      <span className="ml-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">optional</span>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted-foreground">{s.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
