"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { EnrichStepper } from "./enrich-stepper";
import type { RunState } from "./use-enrichment-runner";

/** The display fields of an in-progress single run — derived from RunState so it
 * can't drift from the runner's shape (no id/mode at the presentation layer). */
type SingleRun = Omit<Extract<RunState, { mode: "single" }>, "id" | "mode">;

/**
 * Single-row enrichment progress. Closable only via Cancel — the runner checks
 * the cancel flag between steps and reports the outcome through a notice. Open
 * only while the runner is in `single` mode.
 */
export function EnrichmentRunDialog({
  run,
  onCancel,
}: {
  run: SingleRun | null;
  onCancel: () => void;
}) {
  return (
    <Dialog open={run != null} onOpenChange={() => {}}>
      {run && (
        <DialogContent className="sm:max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Enriching {run.name}</DialogTitle>
            <DialogDescription>
              Researching the web — you review everything before it lands.
            </DialogDescription>
          </DialogHeader>
          <EnrichStepper steps={run.steps} investorType={run.type} />
          <button
            type="button"
            className="self-end text-xs text-muted-foreground underline hover:text-foreground"
            onClick={onCancel}
          >
            Cancel
          </button>
        </DialogContent>
      )}
    </Dialog>
  );
}
