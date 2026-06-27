"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseDollars } from "@/lib/crm/parse-money";
import { usd } from "@/lib/format";
import { spring } from "@/lib/motion";

import type { PipelineCard, RoundSourceOption } from "./types";

/**
 * Dropping a card on Committed is held until this confirms: the check amount
 * (and optionally which round bucket it fills) is what makes the round-fill
 * bar move, so the move and the money land together. The celebration lives
 * in-place — the '= $X' echo pulses when valid, the button morphs to a check
 * on confirm — instead of only firing in a toast after the dialog unmounts.
 */
export function CommitDialog({
  target,
  sources,
  onConfirm,
  onCancel,
}: {
  target: { card: PipelineCard; toStatus: string } | null;
  sources: RoundSourceOption[];
  onConfirm: (amount: number, sourceId: number | null) => void;
  onCancel: () => void;
}) {
  // Fresh per target: the board keys this component by investor id.
  const [raw, setRaw] = useState("");
  const [sourceId, setSourceId] = useState<string>("");
  const [confirmed, setConfirmed] = useState(false);

  const amount = parseDollars(raw);
  const valid = amount !== null && amount > 0;

  function confirm() {
    if (!valid || amount === null || confirmed) return;
    setConfirmed(true);
    // Let the button's success morph register before the dialog closes.
    setTimeout(() => onConfirm(amount, sourceId ? Number(sourceId) : null), 240);
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !confirmed && onCancel()}>
      <DialogContent className="sm:max-w-sm" stagger>
        <DialogReveal>
          <DialogHeader>
            <DialogTitle>Mark {target?.card.name} committed</DialogTitle>
            <DialogDescription>
              {target?.card.checkSize
                ? `Their check was scoped at ${target.card.checkSize} — how much landed?`
                : "How much landed?"}
            </DialogDescription>
          </DialogHeader>
        </DialogReveal>

        <DialogReveal className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="commit-amount" className="text-xs text-muted-foreground">
              Committed amount
            </label>
            <Input
              id="commit-amount"
              autoFocus
              inputMode="decimal"
              placeholder="$250k"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && valid) confirm();
              }}
            />
            <AnimatePresence mode="wait">
              {valid && amount !== null && (
                <motion.p
                  key={amount}
                  initial={{ scale: 1 }}
                  animate={{ scale: [1, 1.03, 1] }}
                  transition={spring.gentle}
                  className="origin-left text-xs tabular-nums text-primary"
                >
                  = {usd(amount)}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          {sources.length > 0 && (
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                Counts toward (optional)
              </label>
              <Select value={sourceId} onValueChange={setSourceId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Round bucket…" />
                </SelectTrigger>
                <SelectContent>
                  {sources.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </DialogReveal>

        <DialogReveal>
          <DialogFooter>
            <Button variant="ghost" onClick={onCancel} disabled={confirmed}>
              Cancel
            </Button>
            <Button disabled={!valid || confirmed} success={confirmed} onClick={confirm}>
              Mark committed
            </Button>
          </DialogFooter>
        </DialogReveal>
      </DialogContent>
    </Dialog>
  );
}
