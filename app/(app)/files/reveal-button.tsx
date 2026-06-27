"use client";

import { useSyncExternalStore } from "react";
import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type RoundBridge = { reveal?: (path: string) => void };

function bridge(): RoundBridge | undefined {
  return (globalThis as unknown as { round?: RoundBridge }).round;
}

const subscribe = () => () => {};
const getSnapshot = () => typeof bridge()?.reveal === "function";
const getServerSnapshot = () => false;

export function RevealButton({ absolutePath }: { absolutePath: string }) {
  const available = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (!available) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Reveal in Finder"
          onClick={() => bridge()?.reveal?.(absolutePath)}
        >
          <ExternalLink className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Reveal in Finder</TooltipContent>
    </Tooltip>
  );
}
