"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";

import { captureObjection } from "@/app/(app)/crm/pipeline/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogReveal,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OBJECTION_CATEGORIES } from "@/lib/crm/stages";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { PipelineCard } from "./types";

/**
 * Lightweight capture when a card lands in Passed: one tap on a category, an
 * optional note, fully skippable. The pass already happened — this just keeps
 * the "why" so patterns across passes become visible (objections table). If the
 * write fails we surface it through `onError` rather than swallowing it.
 */
export function PassObjectionDialog({
  card,
  onClose,
  onError,
}: {
  card: PipelineCard | null;
  onClose: () => void;
  /** Surfaced (e.g. via NoticeBar) when the objection write rejects. */
  onError?: (message: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  // Fresh per card: the board keys this component by investor id.
  const [category, setCategory] = useState<string | null>(null);
  const [detail, setDetail] = useState("");

  function save() {
    const target = card;
    onClose();
    if (!target || !category) return;
    const reason = category;
    const note = detail.trim();
    startTransition(async () => {
      try {
        await captureObjection(target.id, reason, note);
      } catch {
        onError?.(`Couldn't save why ${target.name} passed — try again from the sheet.`);
      }
    });
  }

  return (
    <Dialog open={card !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm" stagger>
        <DialogReveal>
          <DialogHeader>
            <DialogTitle>Why did {card?.name} pass?</DialogTitle>
            <DialogDescription>
              Skippable — but passes cluster, and the pattern is worth keeping.
            </DialogDescription>
          </DialogHeader>
        </DialogReveal>

        <DialogReveal className="flex flex-wrap gap-1.5">
          {OBJECTION_CATEGORIES.map((c) => {
            const selected = category === c;
            return (
              <motion.button
                key={c}
                type="button"
                onClick={() => setCategory(selected ? null : c)}
                animate={{ scale: selected ? 1.06 : 1 }}
                transition={spring.soft}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs transition-colors",
                  selected
                    ? "border-primary bg-primary/10 text-primary"
                    : "text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {c}
              </motion.button>
            );
          })}
        </DialogReveal>

        <DialogReveal>
          <Input
            placeholder="What they actually said (optional)"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && category) save();
            }}
          />
        </DialogReveal>

        <DialogReveal>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Skip
            </Button>
            <Button disabled={!category || pending} onClick={save}>
              Save reason
            </Button>
          </DialogFooter>
        </DialogReveal>
      </DialogContent>
    </Dialog>
  );
}
