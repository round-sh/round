"use client";

import { Check, Copy } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyToClipboard } from "@/lib/clipboard";

/** Toolbar-style icon button that copies an absolute path to the clipboard. */
export function CopyPathButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<number | null>(null);

  async function copy() {
    if (!(await copyToClipboard(value))) return;
    setCopied(true);
    if (timeout.current != null) window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Copy file path"
          onClick={copy}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : "Copy path"}</TooltipContent>
    </Tooltip>
  );
}
