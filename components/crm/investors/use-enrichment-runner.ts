"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  approveEnrichment as approveEnrichmentAction,
  composeEnrichmentAction,
  refreshInvestorSignals,
  rejectEnrichment as rejectEnrichmentAction,
  researchFundAction,
  researchPeopleAction,
} from "@/app/(app)/crm/investors/actions";
import type { Notice } from "@/components/crm/pipeline/notice-bar";
import type { FundResearch, PeopleResearch } from "@/lib/enrichment/investor";

import {
  INITIAL_ENRICH_STEPS,
  type EnrichStepKey,
  type EnrichSteps,
  type EnrichStepState,
} from "./enrich-stepper";
import { type EnrichmentReview } from "./enrichment-review-dialog";
import type { BulkProgress } from "./selection-bar";

/**
 * The full enrichment flow as one state machine, lifted out of the client shell.
 * Owns the cancel token, the single-row stepper run, the bulk progress run, and
 * the field-by-field review queue that lands approved `investors.update`
 * proposals. The four sequential server actions per investor are injected so the
 * loop can be unit-tested; production uses the real actions.
 *
 * Behaviour is identical to the inline version it replaces: each step reports
 * honestly, the cancel flag is only checked between steps (never mid-request),
 * and the same notices fire.
 */

type EnrichTarget = {
  id: number;
  name: string;
  type?: string | null;
  logoSrc?: string | null;
};

type EnrichOutcome = {
  review?: EnrichmentReview;
  error?: string;
  empty?: boolean;
  cancelled?: boolean;
};

/** idle, a single-row stepper run, or a bulk progress run. */
export type RunState =
  | { mode: "idle" }
  | { mode: "single"; id: number; name: string; type?: string | null; steps: EnrichSteps }
  | { mode: "bulk"; progress: BulkProgress };

/** The enrichment server actions, injected so the loop is unit-testable. */
export type EnrichmentActions = {
  researchFund: typeof researchFundAction;
  researchPeople: typeof researchPeopleAction;
  refreshSignals: typeof refreshInvestorSignals;
  compose: typeof composeEnrichmentAction;
  approve: typeof approveEnrichmentAction;
  reject: typeof rejectEnrichmentAction;
};

const DEFAULT_ACTIONS: EnrichmentActions = {
  researchFund: researchFundAction,
  researchPeople: researchPeopleAction,
  refreshSignals: refreshInvestorSignals,
  compose: composeEnrichmentAction,
  approve: approveEnrichmentAction,
  reject: rejectEnrichmentAction,
};

type Options = {
  /** Notice sink — the shell owns the NoticeBar. */
  onNotice: (notice: Notice) => void;
  /** Bumped when an approval/landing happens so an open sheet refetches. */
  onSheetRefresh: () => void;
  /** Override the server actions (tests). */
  actions?: Partial<EnrichmentActions>;
};

export type EnrichmentRunner = {
  run: RunState;
  /** True while a single or bulk run is active (suppresses keyboard triage). */
  busy: boolean;
  startSingle: (id: number, name: string, type?: string | null, logoSrc?: string | null) => Promise<void>;
  startBulk: (targets: EnrichTarget[]) => Promise<void>;
  cancel: () => void;
  // Review queue
  currentReview: EnrichmentReview | null;
  reviewIndex: number;
  reviewTotal: number;
  reviewBusy: boolean;
  approveCurrent: (acceptedFields: string[]) => Promise<void>;
  rejectCurrent: () => Promise<void>;
};

export function useEnrichmentRunner({ onNotice, onSheetRefresh, actions }: Options): EnrichmentRunner {
  // Merge once (not per render); production never injects `actions`, tests do.
  const acts = useMemo<EnrichmentActions>(() => ({ ...DEFAULT_ACTIONS, ...actions }), [actions]);
  // Keep it current without re-binding callbacks, and without a render-phase ref
  // write (the React-compiler lint flags that) — a callback only fires post-effect.
  const actsRef = useRef(acts);
  useEffect(() => {
    actsRef.current = acts;
  }, [acts]);

  const cancelRef = useRef(false);
  const [run, setRun] = useState<RunState>({ mode: "idle" });

  const [reviews, setReviews] = useState<EnrichmentReview[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewBusy, setReviewBusy] = useState(false);

  // ─── The four-step run for one investor ──────────────────────────────────
  const enrichOne = useCallback(
    async (
      id: number,
      name: string,
      onStep: (key: EnrichStepKey, state: EnrichStepState) => void,
      logoSrc?: string | null,
    ): Promise<EnrichOutcome> => {
      const a = actsRef.current;
      let research: FundResearch | null = null;
      let people: PeopleResearch | null = null;
      const sources: string[] = [];

      onStep("fund", "running");
      const f = await a.researchFund(id);
      if (f.ok) {
        research = f.research ?? null;
        sources.push(...(f.sources ?? []));
        onStep("fund", "done");
      } else onStep("fund", "error");
      if (cancelRef.current) return { cancelled: true };

      onStep("people", "running");
      const p = await a.researchPeople(id);
      if (p.ok) {
        people = p.people ?? null;
        sources.push(...(p.sources ?? []));
        onStep("people", "done");
      } else onStep("people", "error");
      if (cancelRef.current) return { cancelled: true };

      onStep("signals", "running");
      const s = await a.refreshSignals(id);
      onStep("signals", s.ok ? "done" : "error");
      if (cancelRef.current) return { cancelled: true };

      if (!f.ok && !p.ok && !s.ok) {
        return { error: f.error ?? "Enrichment failed — nothing could be researched." };
      }

      onStep("compose", "running");
      const c = await a.compose(id, research, people, sources);
      if (!c.ok) {
        onStep("compose", "error");
        return { error: c.error ?? "Enrichment failed while composing the proposal." };
      }
      onStep("compose", c.skippedAi ? "skipped" : "done");
      if (!c.proposalId || !c.fields || c.fields.length === 0) return { empty: true };

      return {
        review: {
          proposalId: c.proposalId,
          investorId: id,
          investorName: name,
          logoSrc: logoSrc ?? null,
          fields: c.fields,
          sources: [...new Set(sources)],
          skippedAi: c.skippedAi,
        },
      };
    },
    [],
  );

  const startSingle = useCallback(
    async (id: number, name: string, type?: string | null, logoSrc?: string | null) => {
      cancelRef.current = false;
      setRun({ mode: "single", id, name, type, steps: { ...INITIAL_ENRICH_STEPS } });
      const result = await enrichOne(
        id,
        name,
        (key, state) =>
          setRun((prev) =>
            prev.mode === "single" && prev.id === id
              ? { ...prev, steps: { ...prev.steps, [key]: state } }
              : prev,
          ),
        logoSrc,
      );
      setRun({ mode: "idle" });
      if (result.cancelled) {
        onNotice({ tone: "hint", text: "Enrichment cancelled." });
      } else if (result.error) {
        onNotice({ tone: "error", text: result.error });
      } else if (result.empty) {
        onNotice({ tone: "hint", text: `Nothing new found for ${name} — the record is up to date.` });
      } else if (result.review) {
        setReviews([result.review]);
        setReviewTotal(1);
      }
    },
    [enrichOne, onNotice],
  );

  const startBulk = useCallback(
    async (targets: EnrichTarget[]) => {
      if (targets.length === 0) return;
      cancelRef.current = false;

      const collected: EnrichmentReview[] = [];
      let failures = 0;
      let empties = 0;
      let i = 0;
      for (; i < targets.length; i++) {
        if (cancelRef.current) break;
        const t = targets[i];
        setRun({
          mode: "bulk",
          progress: {
            done: i,
            total: targets.length,
            currentName: t.name,
            currentType: t.type,
            currentStep: "fund",
          },
        });
        const result = await enrichOne(
          t.id,
          t.name,
          (key, state) => {
            if (state === "running")
              setRun((prev) =>
                prev.mode === "bulk"
                  ? { ...prev, progress: { ...prev.progress, currentStep: key } }
                  : prev,
              );
          },
          t.logoSrc,
        );
        if (result.cancelled) break;
        if (result.error) failures += 1;
        else if (result.empty) empties += 1;
        else if (result.review) collected.push(result.review);
      }
      setRun({ mode: "idle" });

      const ran = cancelRef.current ? i : targets.length;
      const parts = [`Enriched ${ran}/${targets.length}`];
      if (collected.length > 0) parts.push(`${collected.length} to review`);
      if (empties > 0) parts.push(`${empties} already up to date`);
      if (failures > 0) parts.push(`${failures} failed`);
      onNotice({
        tone: failures > 0 ? "warning" : "default",
        text: `${parts.join(" · ")}${cancelRef.current ? " (cancelled)" : ""}`,
      });

      if (collected.length > 0) {
        setReviews(collected);
        setReviewTotal(collected.length);
      }
    },
    [enrichOne, onNotice],
  );

  const cancel = useCallback(() => {
    cancelRef.current = true;
  }, []);

  // ─── Review queue ────────────────────────────────────────────────────────
  const currentReview = reviews[0] ?? null;
  const reviewIndex = reviewTotal - reviews.length;

  const approveCurrent = useCallback(
    async (acceptedFields: string[]) => {
      const review = reviews[0];
      if (!review) return;
      setReviewBusy(true);
      const res = await actsRef.current.approve(review.proposalId, acceptedFields);
      setReviewBusy(false);
      if (!res.ok) {
        onNotice({ tone: "error", text: res.error ?? "The approval didn't apply." });
        return;
      }
      onNotice({
        tone: "default",
        text: `Applied ${acceptedFields.length} field${acceptedFields.length === 1 ? "" : "s"} to ${review.investorName}.`,
      });
      onSheetRefresh();
      setReviews((prev) => prev.slice(1));
    },
    [reviews, onNotice, onSheetRefresh],
  );

  const rejectCurrent = useCallback(async () => {
    const review = reviews[0];
    if (!review) return;
    setReviewBusy(true);
    const res = await actsRef.current.reject(review.proposalId);
    setReviewBusy(false);
    if (!res.ok) {
      onNotice({ tone: "error", text: res.error ?? "The rejection didn't save." });
      return;
    }
    setReviews((prev) => prev.slice(1));
  }, [reviews, onNotice]);

  return {
    run,
    busy: run.mode !== "idle",
    startSingle,
    startBulk,
    cancel,
    currentReview,
    reviewIndex,
    reviewTotal,
    reviewBusy,
    approveCurrent,
    rejectCurrent,
  };
}
