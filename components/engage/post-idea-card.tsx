"use client";

import * as React from "react";
import { Check, ExternalLink, PenLine, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { dismissIdea, markIdeaPosted } from "@/app/(app)/engage/actions";
import type { PostIdeaDTO } from "./types";

/**
 * A "worth writing about" idea — an agent-drafted post in the founder's voice,
 * hook-forward. Open the X composer prefilled (never auto-posts), then confirm
 * you posted it (clears the idea) — or dismiss one you don't want. The parent
 * owns the optimistic removal.
 */
export function PostIdeaCard({ idea, onResolve }: { idea: PostIdeaDTO; onResolve: (id: number) => void }) {
  const [pending, start] = React.useTransition();

  const openComposer = () => {
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(idea.body)}`, "_blank", "noopener");
  };

  const markPosted = () => {
    onResolve(idea.id); // optimistic
    start(() => {
      void markIdeaPosted(idea.id);
    });
  };

  const dismiss = () => {
    onResolve(idea.id); // optimistic
    start(() => {
      void dismissIdea(idea.id);
    });
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-medium text-primary">
          <PenLine className="size-3.5" /> Post idea
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-muted-foreground"
          disabled={pending}
          onClick={dismiss}
          title="Dismiss this idea"
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{idea.body}</p>
      <div className="flex items-center justify-end gap-1.5">
        <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={openComposer}>
          Open in composer <ExternalLink className="size-3" />
        </Button>
        <Button
          size="sm"
          className="h-7 gap-1 px-2.5 text-xs"
          disabled={pending}
          onClick={markPosted}
          title="I posted this — clear it"
        >
          <Check className="size-3" /> Posted
        </Button>
      </div>
    </div>
  );
}
