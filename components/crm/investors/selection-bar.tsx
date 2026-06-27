"use client";

import { Loader2, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { enrichStepLabels, type EnrichStepKey } from "./enrich-stepper";

export type BulkProgress = {
  done: number;
  total: number;
  currentName: string;
  currentType?: string | null;
  currentStep: EnrichStepKey;
};

/**
 * Bulk actions for checkbox-selected rows. While a bulk enrichment runs it
 * becomes the progress readout (i/n + the current investor's step) with Cancel;
 * the runner checks the cancel flag between steps.
 */
export function InvestorsSelectionBar({
  count,
  progress,
  canEnrich,
  onEnrich,
  onClear,
  onCancel,
}: {
  count: number;
  progress: BulkProgress | null;
  canEnrich: boolean;
  onEnrich: () => void;
  onClear: () => void;
  onCancel: () => void;
}) {
  if (progress) {
    const stepLabel = enrichStepLabels(progress.currentType)[progress.currentStep];
    return (
      <div className="absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-primary/40 bg-card px-3 py-2 text-sm shadow-lg">
        <Loader2 className="size-3.5 animate-spin text-primary" />
        <span className="tabular-nums">
          {progress.done + 1}/{progress.total}
        </span>
        <span className="max-w-64 truncate">
          <span className="font-medium">{progress.currentName}</span>
          <span className="text-muted-foreground">: {stepLabel}…</span>
        </span>
        <Button size="sm" variant="ghost" className="h-7 gap-1" onClick={onCancel}>
          <X className="size-3.5" /> Cancel
        </Button>
      </div>
    );
  }

  return (
    <div className="absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-primary/40 bg-card px-3 py-2 text-sm shadow-lg">
      <span className="font-medium tabular-nums">{count} selected</span>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1.5"
        disabled={!canEnrich}
        title={canEnrich ? undefined : "Set EXA_API_KEY to enable enrichment"}
        onClick={onEnrich}
      >
        <Sparkles className="size-3.5" /> Enrich selected
      </Button>
      <Button size="sm" variant="ghost" className="h-7 gap-1" onClick={onClear}>
        <X className="size-3.5" /> Clear
      </Button>
    </div>
  );
}
