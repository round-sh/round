"use client";

import * as React from "react";
import { Check, Copy, Loader2, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useRound } from "@/components/round/round-provider";

/**
 * Compact Round controls projected into the app header: switch the active
 * scenario, duplicate it, and a quiet autosave indicator. The control surface
 * for "which model am I looking at".
 */
export function RoundHeaderControls() {
  const { scenarios, activeId, setActiveId, scenario, saving, duplicate } = useRound();
  const [pending, startTransition] = React.useTransition();

  const onDuplicate = () => {
    const base = scenario.name.replace(/ copy.*$/i, "");
    startTransition(async () => {
      await duplicate(`${base} copy`);
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Scenario"
            className="h-7 max-w-48 gap-1.5 px-2 font-normal"
          >
            <SlidersHorizontal className="size-3.5 text-muted-foreground" />
            <span className="truncate">{scenario.name}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuLabel>Scenario</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={String(activeId)}
            onValueChange={(v) => setActiveId(Number(v))}
          >
            {scenarios.map((s) => (
              <DropdownMenuRadioItem key={s.id} value={String(s.id)}>
                {s.name}
                {s.isDefault ? " · default" : ""}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onDuplicate}
            disabled={pending}
            aria-label="Duplicate scenario"
          >
            <Copy className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Duplicate scenario</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex size-7 items-center justify-center text-muted-foreground">
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Check className="size-3.5 text-primary" />
            )}
            <span className="sr-only" aria-live="polite">
              {saving ? "Saving…" : "Saved locally"}
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{saving ? "Saving…" : "Saved locally"}</TooltipContent>
      </Tooltip>
    </>
  );
}
