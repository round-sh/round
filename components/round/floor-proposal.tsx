"use client";

import * as React from "react";
import { motion } from "motion/react";
import { Sparkles, Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { runModel } from "@/lib/round/engine";
import { teamFloorVerdict } from "@/lib/round/select";
import { pct } from "@/lib/format";
import type { Round, ScenarioInput } from "@/lib/round/types";
import { spring } from "@/lib/motion";

/**
 * The under-floor verdict, made actionable. Given the active scenario + its
 * team floor, this finds the smallest single-lever change that clears the
 * floor — priority order: trim founder secondary on the last priced round,
 * then shrink that round's pool refresh, then lower its raise target — and
 * renders one agent-styled line with a one-click Apply.
 *
 * Deterministic by design: each candidate clones the scenario, nudges one
 * lever, and re-runs the pure engine to check the floor — no search, no in-app
 * LLM. It styles a rules-based suggestion as the product's propose→apply loop.
 * Renders nothing when the floor already clears.
 */

const lastPricedRound = (rounds: Round[]): Round | null => {
  const priced = rounds
    .filter((r) => r.kind === "priced")
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  return priced.at(-1) ?? null;
};

/** Replace one round in the scenario's rounds list with a patched copy. */
const withRoundPatch = (
  s: ScenarioInput,
  roundId: number,
  patch: Partial<Round>,
): ScenarioInput => ({
  ...s,
  rounds: s.rounds.map((r) => (r.id === roundId ? { ...r, ...patch } : r)),
});

interface Candidate {
  /** The single-round patch to apply on Apply. */
  apply: { roundId: number; patch: Partial<Round> };
  /** One-line, deterministic agent copy. */
  summary: React.ReactNode;
}

/**
 * Search the three named levers in priority order, returning the first that
 * fully clears the floor. Each lever is swept down toward 0 in fixed steps so
 * the suggestion is the *gentlest* clearing change, not a blunt zero-out.
 */
function findCandidate(
  scenario: ScenarioInput,
  floor: number,
  teamFinal: number,
): Candidate | null {
  const last = lastPricedRound(scenario.rounds);
  if (!last) return null;

  // Sweep a lever from its current value down to 0 in 1-point steps; return the
  // largest (gentlest) value that clears, so we trim as little as possible.
  const sweep = (
    current: number,
    build: (next: number) => Partial<Round>,
  ): { next: number; team: number } | null => {
    for (let next = Math.max(0, current - 0.01); next >= -1e-9; next -= 0.01) {
      const n = Math.max(0, Math.round(next * 1000) / 1000);
      const cand = withRoundPatch(scenario, last.id, build(n));
      // One engine run per step — read both `meets` and `teamPct` off it.
      const v = teamFloorVerdict(runModel(cand), floor);
      if (v.meets) return { next: n, team: v.teamPct };
      if (n <= 0) break;
    }
    return null;
  };

  // 1) Founder secondary on the last priced round.
  const sec = last.founderSecondaryPct ?? 0;
  if (sec > 0) {
    const hit = sweep(sec, (n) => ({ founderSecondaryPct: n }));
    if (hit) {
      return {
        apply: { roundId: last.id, patch: { founderSecondaryPct: hit.next } },
        summary: (
          <>
            trim {last.name} secondary{" "}
            <span className="tabular-nums">{pct(sec, 0)}</span> →{" "}
            <span className="tabular-nums">{pct(hit.next, 0)}</span> to clear your{" "}
            <span className="tabular-nums">{pct(floor, 0)}</span> floor (
            <span className="tabular-nums">+{pct(hit.team - teamFinal)}</span> team)
          </>
        ),
      };
    }
  }

  // 2) Pool refresh on the last priced round (pre-money — founders eat it).
  const pool = last.poolRefreshTargetPct ?? 0;
  if (pool > 0) {
    const hit = sweep(pool, (n) => ({ poolRefreshTargetPct: n }));
    if (hit) {
      return {
        apply: { roundId: last.id, patch: { poolRefreshTargetPct: hit.next } },
        summary: (
          <>
            shrink {last.name} pool refresh{" "}
            <span className="tabular-nums">{pct(pool, 0)}</span> →{" "}
            <span className="tabular-nums">{pct(hit.next, 0)}</span> to clear your{" "}
            <span className="tabular-nums">{pct(floor, 0)}</span> floor (
            <span className="tabular-nums">+{pct(hit.team - teamFinal)}</span> team)
          </>
        ),
      };
    }
  }

  // 3) Lower the last priced round's raise target (less new money → less
  //    dilution). Sweep in 10% steps down to half the current target.
  const target = last.targetAmount ?? 0;
  if (target > 0) {
    for (let frac = 0.9; frac >= 0.5 - 1e-9; frac -= 0.1) {
      const next = Math.round(target * frac);
      const cand = withRoundPatch(scenario, last.id, { targetAmount: next });
      const v = teamFloorVerdict(runModel(cand), floor);
      if (v.meets) {
        const team = v.teamPct;
        return {
          apply: { roundId: last.id, patch: { targetAmount: next } },
          summary: (
            <>
              cut {last.name} target by{" "}
              <span className="tabular-nums">{pct(1 - frac, 0)}</span> to clear your{" "}
              <span className="tabular-nums">{pct(floor, 0)}</span> floor (
              <span className="tabular-nums">+{pct(team - teamFinal)}</span> team)
            </>
          ),
        };
      }
    }
  }

  return null;
}

export function FloorProposal({
  scenario,
  floor,
  teamFinal,
  meets,
  onApply,
}: {
  scenario: ScenarioInput;
  floor: number;
  /** Current team ownership at the final stage. */
  teamFinal: number;
  /** Whether the floor already clears (meets || at floor) — render nothing if so. */
  meets: boolean;
  /** Apply a single-round lever patch to the active scenario. */
  onApply: (rounds: Round[]) => void;
}) {
  const [dismissed, setDismissed] = React.useState(false);

  const candidate = React.useMemo(
    () => (meets ? null : findCandidate(scenario, floor, teamFinal)),
    [scenario, floor, teamFinal, meets],
  );

  if (meets || dismissed) return null;

  // No single lever clears the floor — point the founder at Setup instead.
  if (!candidate) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={spring.gentle}
        className="flex flex-wrap items-center gap-2.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2"
      >
        <Sparkles className="size-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 text-xs text-foreground">
          No single lever clears the floor — open setup to rework the round.
        </p>
        <Button asChild size="sm" variant="ghost" className="h-6 gap-1 px-2 text-xs">
          <a href="/round/setup">Open setup</a>
        </Button>
      </motion.div>
    );
  }

  const apply = () => {
    onApply(
      scenario.rounds.map((r) =>
        r.id === candidate.apply.roundId ? { ...r, ...candidate.apply.patch } : r,
      ),
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.gentle}
      className="flex flex-wrap items-center gap-2.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2"
    >
      <Sparkles className="size-4 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-xs text-foreground">
        <span className="text-muted-foreground">Agent suggests — </span>
        {candidate.summary}.
      </p>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button size="sm" className="h-6 gap-1 px-2 text-xs" onClick={apply}>
          <Check className="size-3" /> Apply
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 gap-1 px-2 text-xs"
          onClick={() => setDismissed(true)}
        >
          <X className="size-3" /> Dismiss
        </Button>
      </div>
    </motion.div>
  );
}
