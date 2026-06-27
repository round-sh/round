"use client";

import { Palette } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAccent } from "@/components/workspace/accent-provider";
import { ACCENTS } from "@/lib/theme/accents";
import { cn } from "@/lib/utils";

/**
 * Swatch-grid popover for picking the app accent color. The trigger icon is
 * tinted via text-primary, so it always shows the live accent without any
 * client-only state leaking into SSR markup.
 */
export function AccentPicker() {
  const { accent, setAccent } = useAccent();

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label="Accent color"
            >
              <Palette className="size-4 text-primary" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Accent color</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        <div className="grid grid-cols-4 gap-1.5 p-1">
          {ACCENTS.map(({ id, label, swatch }) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              title={label}
              onClick={() => setAccent(id)}
              className={cn(
                "size-6 rounded-full transition-transform hover:scale-110",
                accent === id && "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
              )}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
