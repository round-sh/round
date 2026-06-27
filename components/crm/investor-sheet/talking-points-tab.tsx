"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";
import { Sparkles } from "lucide-react";

import {
  generateTalkingPointsAction,
  saveTalkingPoints,
} from "@/app/(app)/crm/investors/actions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { riseVariants, staggerContainer } from "@/lib/motion";

import { AccentPulse, FieldLabel, SuccessToast } from "./_field";
import type { InvestorDetail } from "./investor-sheet";

/** Render the markdown bullet list, cascading each point in on mount. */
function PointsList({ text }: { text: string }) {
  const points = text
    .split("\n")
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  return (
    <motion.ul
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-2"
    >
      {points.map((p, i) => (
        <motion.li
          key={i}
          variants={riseVariants}
          className="flex gap-2 text-sm text-foreground"
        >
          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-primary/70" />
          <span className="min-w-0">{p}</span>
        </motion.li>
      ))}
    </motion.ul>
  );
}

/**
 * Curated talking points tailored to this investor + the founder's product.
 * Generate → review the draft in place → Save (the founder's review IS the
 * approval; saving snapshots to the markdown profile + git like any founder
 * edit). Nothing is written until Save. The wait reads as Claude thinking and
 * the save celebrates with a Check bounce + an accent pulse on the saved list.
 */
export function TalkingPointsTab({
  detail,
  refresh,
}: {
  detail: InvestorDetail;
  refresh: () => void;
}) {
  const inv = detail.investor;
  const [generating, startGenerate] = useTransition();
  const [saving, startSave] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [savedPulse, setSavedPulse] = useState(0);

  const generate = () =>
    startGenerate(async () => {
      setError(null);
      setConfirmation(null);
      const result = await generateTalkingPointsAction(inv.id);
      if (result.ok && result.text) setDraft(result.text);
      else setError(result.error ?? "Generation failed.");
    });

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-4"
    >
      <motion.div variants={riseVariants} className="flex items-center justify-between gap-2">
        <FieldLabel>{inv.talkingPoints ? "Saved talking points" : "Talking points"}</FieldLabel>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 text-xs"
          disabled={generating || saving || !detail.capabilities.anthropic}
          onClick={generate}
        >
          <Sparkles className="size-3" />
          {generating ? "Generating…" : inv.talkingPoints || draft ? "Regenerate" : "Generate"}
        </Button>
      </motion.div>

      {!detail.capabilities.anthropic && (
        <motion.p
          variants={riseVariants}
          className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground"
        >
          Add <code className="font-mono">ANTHROPIC_API_KEY</code> to{" "}
          <code className="font-mono">.env.local</code> to generate talking points tailored to
          this investor and your company docs.
        </motion.p>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}

      {generating && (
        <motion.div
          variants={riseVariants}
          className="flex flex-col gap-2 rounded-lg bg-muted/30 p-3"
        >
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <motion.span
              animate={{ opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
              className="flex"
            >
              <Sparkles className="size-3.5 text-primary" />
            </motion.span>
            Claude is drafting from your docs + their profile…
          </p>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/6" />
        </motion.div>
      )}

      {draft && !generating && (
        <motion.div
          variants={riseVariants}
          className="flex flex-col gap-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3"
        >
          <FieldLabel>Generated draft — review before saving</FieldLabel>
          <PointsList text={draft} />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="h-7 text-xs"
              disabled={saving}
              onClick={() =>
                startSave(async () => {
                  const result = await saveTalkingPoints(inv.id, draft);
                  if (result.ok) {
                    setDraft(null);
                    setSavedPulse((k) => k + 1);
                    setConfirmation(result.warning ?? "Saved — profile markdown updated.");
                    refresh();
                  } else {
                    setError(result.error ?? "Save failed.");
                  }
                })
              }
            >
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              Discard
            </Button>
          </div>
        </motion.div>
      )}

      <SuccessToast message={confirmation} onDismiss={() => setConfirmation(null)} />

      {inv.talkingPoints ? (
        <motion.div variants={riseVariants}>
          <AccentPulse pulseKey={savedPulse} className="w-full">
            <PointsList text={inv.talkingPoints} />
          </AccentPulse>
        </motion.div>
      ) : (
        !draft &&
        !generating &&
        detail.capabilities.anthropic && (
          <motion.p
            variants={riseVariants}
            className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground"
          >
            No talking points yet — generate a set tailored to {inv.name} from your company docs
            and their profile{detail.signals.length > 0 ? " and recent signals" : ""}.
          </motion.p>
        )
      )}
    </motion.div>
  );
}
