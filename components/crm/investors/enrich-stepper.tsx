"use client";

import { Check, Circle, Loader2, Minus, X } from "lucide-react";

import { cn } from "@/lib/utils";

export type EnrichStepKey = "fund" | "people" | "signals" | "compose";
export type EnrichStepState = "pending" | "running" | "done" | "skipped" | "error";
export type EnrichSteps = Record<EnrichStepKey, EnrichStepState>;
export type EnrichStepLabels = Record<EnrichStepKey, string>;

const ENRICH_STEP_KEYS: EnrichStepKey[] = ["fund", "people", "signals", "compose"];

/** Step copy tuned to the investor type — "Researching fund" is wrong for an angel. */
export function enrichStepLabels(investorType?: string | null): EnrichStepLabels {
  switch (investorType) {
    case "Angel":
      return {
        fund: "Researching profile",
        people: "Finding contact info",
        signals: "Fetching signals",
        compose: "Drafting talking points",
      };
    case "Accelerator":
      return {
        fund: "Researching accelerator",
        people: "Finding contacts",
        signals: "Fetching signals",
        compose: "Drafting talking points",
      };
    case "Strategic/CVC":
      return {
        fund: "Researching strategic investor",
        people: "Finding contacts",
        signals: "Fetching signals",
        compose: "Drafting talking points",
      };
    case "Fund":
      return {
        fund: "Researching fund",
        people: "Finding partners",
        signals: "Fetching signals",
        compose: "Drafting talking points",
      };
    default:
      return {
        fund: "Researching investor",
        people: "Finding contacts",
        signals: "Fetching signals",
        compose: "Drafting talking points",
      };
  }
}

export const INITIAL_ENRICH_STEPS: EnrichSteps = {
  fund: "pending",
  people: "pending",
  signals: "pending",
  compose: "pending",
};

function StepIcon({ state }: { state: EnrichStepState }) {
  switch (state) {
    case "running":
      return <Loader2 className="size-3.5 animate-spin text-primary" />;
    case "done":
      return <Check className="size-3.5 text-primary" />;
    case "skipped":
      return <Minus className="size-3.5 text-muted-foreground" />;
    case "error":
      return <X className="size-3.5 text-rose-500" />;
    default:
      return <Circle className="size-3.5 text-muted-foreground/40" />;
  }
}

/** The honest progress list behind single + bulk enrichment runs. */
export function EnrichStepper({
  steps,
  investorType,
}: {
  steps: EnrichSteps;
  investorType?: string | null;
}) {
  const labels = enrichStepLabels(investorType);
  return (
    <ol className="flex flex-col gap-2">
      {ENRICH_STEP_KEYS.map((key) => {
        const state = steps[key];
        const label = labels[key];
        return (
          <li key={key} className="flex items-center gap-2 text-sm">
            <StepIcon state={state} />
            <span
              className={cn(
                state === "pending" && "text-muted-foreground/60",
                state === "running" && "text-foreground",
                state === "done" && "text-foreground",
                state === "skipped" && "text-muted-foreground",
                state === "error" && "text-rose-600 dark:text-rose-400",
              )}
            >
              {label}
              {state === "skipped" && key === "compose" && (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  — no Anthropic key, research only
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
