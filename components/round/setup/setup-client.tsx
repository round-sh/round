"use client";

import * as React from "react";
import { AnimatePresence } from "motion/react";
import { Plus } from "lucide-react";

import {
  approveRoundProposal,
  dismissRoundProposal,
} from "@/app/(app)/round/actions";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { StatCard } from "@/components/round/stat-card";
import { LeverAmount, LeverNumber, LeverSlider } from "@/components/round/lever-row";
import { useRound } from "@/components/round/round-provider";
import { InvestmentList } from "@/components/round/setup/investment-list";
import type { InvestorOption } from "@/components/round/setup/investor-combobox";
import { RoundCard } from "@/components/round/setup/round-card";
import {
  FillBadge,
  RoundSummary,
  type RoundTraction,
} from "@/components/round/setup/round-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { nextLocalId } from "@/lib/round/serialize";
import {
  finalStageIndex,
  raisingRoundId,
  roundFillSummary,
  teamFloorVerdict,
} from "@/lib/round/select";
import type { Investment, Round } from "@/lib/round/types";
import type { RoundStage } from "@/components/round/setup/round-card";
import { pct, usd, usdCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A pending agent move about the round, snapshotted server-side (see page.tsx). */
export interface RoundProposal {
  id: number;
  kind: string;
  summary: string;
  /** Round it targets, or null for a round-wide move (shown above the rail). */
  roundId: number | null;
}

export function SetupClient({
  traction,
  investorOptions,
  roundProposals,
}: {
  traction: RoundTraction;
  investorOptions: InvestorOption[];
  roundProposals: RoundProposal[];
}) {
  const { scenario, model, setRounds, setInvestments } = useRound();

  const rounds = scenario.rounds;
  // Open the live raise by default — that's the round the founder is working.
  const [openIds, setOpenIds] = React.useState<Set<number>>(() => {
    const focus = raisingRoundId(rounds, scenario.investments) ?? rounds[0]?.id;
    return new Set(focus != null ? [focus] : []);
  });

  const toggleRound = (id: number, open: boolean) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  // ---- Round actions -----------------------------------------------------
  const addRound = (kind: Round["kind"]) => {
    const id = nextLocalId(rounds);
    const count = rounds.filter((r) => r.kind === kind).length + 1;
    const round: Round =
      kind === "safe"
        ? { id, name: `SAFE ${count}`, kind: "safe", yearsToExit: 6 }
        : {
            id,
            name: count === 1 ? "Seed" : `Priced ${count}`,
            kind: "priced",
            postMoneyVal: 12_000_000,
            poolRefreshTargetPct: 0.1,
            founderSecondaryPct: 0,
            yearsToExit: 6,
          };
    setRounds([...rounds, round]);
    setOpenIds((prev) => new Set(prev).add(id));
  };

  // Removing a round drops every investment that belonged to it — confirm in an
  // in-app dialog (not a native window.confirm) before destroying anything.
  const [removalTarget, setRemovalTarget] = React.useState<number | null>(null);

  const removeRound = (id: number) => setRemovalTarget(id);

  const removalRound = rounds.find((r) => r.id === removalTarget) ?? null;
  const removalCount = removalTarget == null
    ? 0
    : scenario.investments.filter((inv) => inv.roundId === removalTarget).length;

  const confirmRemoveRound = () => {
    const id = removalTarget;
    if (id == null) return;
    setRounds(rounds.filter((r) => r.id !== id));
    // Drop investments that belonged to the removed round.
    setInvestments(scenario.investments.filter((inv) => inv.roundId !== id));
    setOpenIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setRemovalTarget(null);
  };

  const moveRound = (id: number, dir: -1 | 1) => {
    const i = rounds.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rounds.length) return;
    const next = rounds.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setRounds(next);
  };

  const patchRound = (id: number, patch: Partial<Round>) => {
    setRounds(rounds.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  // ---- Per-round summaries ----------------------------------------------
  const summaries = React.useMemo(() => {
    const finalIdx = finalStageIndex(model);
    const pctByInv = new Map<number, number>();
    for (const h of model.holders)
      if (h.investmentId != null) pctByInv.set(h.investmentId, h.pct[finalIdx] ?? 0);

    return new Map(
      rounds.map((round) => {
        const investments = scenario.investments.filter(
          (inv) => inv.roundId === round.id,
        );
        const raised = investments.reduce((s, inv) => s + inv.amount, 0);
        let secured = 0;
        let paid = 0;
        for (const inv of investments) {
          const status = inv.status ?? "planned";
          if (status !== "planned") secured += inv.amount;
          if (status === "paid") paid += inv.amount;
        }
        const soldPct = investments.reduce(
          (s, inv) => s + (pctByInv.get(inv.id ?? -1) ?? 0),
          0,
        );
        let valuation: { value: string; label: string } | null = null;
        if (round.kind === "priced") {
          if (round.postMoneyVal)
            valuation = { value: usdCompact(round.postMoneyVal), label: "post" };
        } else {
          const caps = [
            ...new Set(
              investments
                .map((inv) => inv.valuationCap)
                .filter((c): c is number => c != null && c > 0),
            ),
          ];
          if (caps.length === 1)
            valuation = { value: usdCompact(caps[0]), label: "cap" };
          else if (caps.length > 1)
            valuation = {
              value: `${usdCompact(Math.min(...caps))}–${usdCompact(
                Math.max(...caps),
              )}`,
              label: "cap",
            };
        }
        const fill = roundFillSummary({
          target: round.targetAmount ?? 0,
          planned: raised,
          secured,
          paid,
        });
        return [
          round.id,
          { investments, raised, secured, paid, soldPct, valuation, fill },
        ] as const;
      }),
    );
  }, [rounds, scenario.investments, model]);

  const raisingId = React.useMemo(
    () => raisingRoundId(rounds, scenario.investments),
    [rounds, scenario.investments],
  );
  const raisingIdx = rounds.findIndex((r) => r.id === raisingId);

  const setRoundInvestments = (roundId: number, rows: Investment[]) => {
    // Splice the edited subset back into the full list, preserving other rounds.
    const others = scenario.investments.filter((inv) => inv.roundId !== roundId);
    setInvestments([...others, ...rows]);
  };

  // ---- Agent proposals ---------------------------------------------------
  // Pending round.* moves, indexed by target round; null-roundId moves are
  // round-wide and surface above the right rail.
  const [reviewError, setReviewError] = React.useState<string | null>(null);
  const proposalsByRound = React.useMemo(() => {
    const map = new Map<number, RoundProposal[]>();
    for (const p of roundProposals) {
      if (p.roundId == null) continue;
      const list = map.get(p.roundId) ?? [];
      list.push(p);
      map.set(p.roundId, list);
    }
    return map;
  }, [roundProposals]);
  const railProposals = React.useMemo(
    () => roundProposals.filter((p) => p.roundId == null),
    [roundProposals],
  );

  const approveProposal = async (id: number) => {
    setReviewError(null);
    const res = await approveRoundProposal(id);
    if (!res.ok) setReviewError(res.error ?? "Couldn't apply that move.");
  };
  const dismissProposal = async (id: number) => {
    setReviewError(null);
    const res = await dismissRoundProposal(id);
    if (!res.ok) setReviewError(res.error ?? "Couldn't dismiss that move.");
  };

  // ---- Headline readouts -----------------------------------------------
  // Total committed, split by the kind of round each investment sits in.
  const roundKindById = React.useMemo(
    () => new Map(rounds.map((r) => [r.id, r.kind] as const)),
    [rounds],
  );
  const committed = scenario.investments.reduce(
    (acc, inv) => {
      acc.total += inv.amount;
      if (roundKindById.get(inv.roundId) === "priced") acc.priced += inv.amount;
      else acc.safe += inv.amount;
      return acc;
    },
    { total: 0, safe: 0, priced: 0 },
  );
  const lastPriced = model.pricedRounds[model.pricedRounds.length - 1];
  const postMoney = lastPriced?.postMoneyVal ?? null;
  const founderFinal = model.founder.founderPctFinal;
  const teamFloor = scenario.teamFloor;
  const { teamPct: teamFinal, meets: teamMeets } = teamFloorVerdict(model, teamFloor);

  return (
    <>
      <div className="grid gap-6 @4xl/panel:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        {/* LEFT — one card per round */}
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="font-heading text-[15px] font-normal">Rounds</h2>
            <p className="text-xs text-muted-foreground">
              Each round is a financing event. Order is the order they close.
            </p>
          </div>

          {rounds.map((round, i) => {
            const s = summaries.get(round.id)!;
            const stage: RoundStage =
              raisingId == null || i < raisingIdx
                ? "closed"
                : i === raisingIdx
                  ? "raising"
                  : "modeled";
            const cardProposals = proposalsByRound.get(round.id) ?? [];
            return (
              <div key={round.id} className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                  {cardProposals.map((p) => (
                    <AgentProposalBanner
                      key={p.id}
                      summary={p.summary}
                      onApprove={() => approveProposal(p.id)}
                      onReject={() => dismissProposal(p.id)}
                    />
                  ))}
                </AnimatePresence>
                <RoundCard
                round={round}
                stage={stage}
                funding={{
                  raised: s.raised,
                  investorCount: s.investments.length,
                  target: round.targetAmount ?? 0,
                  secured: s.secured,
                  paid: s.paid,
                }}
                soldPct={s.soldPct}
                valuation={s.valuation}
                open={openIds.has(round.id)}
                onOpenChange={(open) => toggleRound(round.id, open)}
                canUp={i > 0}
                canDown={i < rounds.length - 1}
                onMove={(dir) => moveRound(round.id, dir)}
                onRemove={() => removeRound(round.id)}
              >
                <div className="flex flex-col gap-5">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`round-name-${round.id}`}
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Round name
                    </label>
                    <Input
                      id={`round-name-${round.id}`}
                      value={round.name}
                      onChange={(e) => patchRound(round.id, { name: e.target.value })}
                      className="h-9 w-56 font-medium"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">
                      Terms
                    </span>
                    <div className="rounded-lg border bg-muted/20 px-4 py-1 divide-y divide-border/60">
                      <LeverAmount
                        label="Target raise"
                        hint="Committed and paid checks fill this."
                        value={round.targetAmount ?? 0}
                        onChange={(v) => patchRound(round.id, { targetAmount: v })}
                        step={50_000}
                        minMax={Math.max(
                          5_000_000,
                          s.raised,
                          stage === "raising" ? traction.targetTotal : 0,
                        )}
                      />
                      {/* Live verdict: do the listed checks fill the target? */}
                      {s.fill.status === "no-target" && s.raised === 0 ? null : (
                        <div className="flex items-center justify-between gap-3 py-3 text-xs tabular-nums text-muted-foreground">
                          <span>
                            {s.raised > 0 ? (
                              <>
                                Checks total{" "}
                                <span className="text-foreground">
                                  {usdCompact(s.raised)}
                                </span>
                              </>
                            ) : (
                              <>No checks yet</>
                            )}
                          </span>
                          {s.fill.status === "no-target" ? (
                            <span>No target set</span>
                          ) : (
                            <FillBadge fill={s.fill} />
                          )}
                        </div>
                      )}
                      {round.kind === "priced" ? (
                        <>
                        <LeverNumber
                          label="Post-money valuation"
                          hint="The round's headline number."
                          value={round.postMoneyVal ?? 0}
                          onChange={(v) => patchRound(round.id, { postMoneyVal: v })}
                          step={500_000}
                          prefix="$"
                        />
                        <LeverSlider
                          label="Option pool refresh"
                          hint="Unallocated pool as a share of post-money."
                          value={round.poolRefreshTargetPct ?? 0}
                          min={0}
                          max={0.25}
                          step={0.005}
                          onChange={(v) =>
                            patchRound(round.id, { poolRefreshTargetPct: v })
                          }
                          format={(v) => pct(v)}
                        />
                        <LeverSlider
                          label="Founder secondary"
                          hint="Share of remaining founder stock sold for cash."
                          value={round.founderSecondaryPct ?? 0}
                          min={0}
                          max={0.3}
                          step={0.005}
                          onChange={(v) =>
                            patchRound(round.id, { founderSecondaryPct: v })
                          }
                          format={(v) => pct(v)}
                        />
                        <LeverNumber
                          label="Years to exit"
                          hint="Used for IRR and time-value."
                          value={round.yearsToExit ?? 0}
                          onChange={(v) => patchRound(round.id, { yearsToExit: v })}
                          step={1}
                          suffix="yrs"
                        />
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* The live raise gets the full target/checks/traction picture. */}
                  {stage === "raising" ? (
                    <RoundSummary
                      fill={s.fill}
                      traction={traction}
                      onReconcileTarget={(t) =>
                        patchRound(round.id, { targetAmount: t })
                      }
                    />
                  ) : null}

                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Investments
                      </span>
                      {round.kind === "safe" ? (
                        <span className="text-xs text-muted-foreground">
                          Capped SAFEs convert at the next priced round.
                        </span>
                      ) : null}
                    </div>
                    <InvestmentList
                      round={round}
                      investments={s.investments}
                      scenario={scenario}
                      model={model}
                      investorOptions={investorOptions}
                      onChange={(rows) => setRoundInvestments(round.id, rows)}
                    />
                  </div>
                </div>
              </RoundCard>
              </div>
            );
          })}

          {/* Add affordance lives where the new card appears; doubles as the
              empty state. "Round" in the label disambiguates from the
              "+ Add SAFE" investment button inside each card. */}
          <div
            className={cn(
              "flex flex-col items-center gap-3 rounded-lg border border-dashed px-5",
              rounds.length === 0 ? "py-8" : "py-3",
            )}
          >
            {rounds.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No rounds yet — start with a SAFE, or jump straight to a priced
                round.
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => addRound("safe")}
                className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Plus className="size-3.5" />
                SAFE round
              </button>
              <button
                type="button"
                onClick={() => addRound("priced")}
                className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Plus className="size-3.5" />
                Priced round
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT — readout */}
        <aside className="flex min-w-0 flex-col gap-3 @4xl/panel:sticky @4xl/panel:top-6 @4xl/panel:self-start">
          {/* Round-wide agent moves land above the readout the founder anchors on. */}
          <AnimatePresence initial={false}>
            {railProposals.map((p) => (
              <AgentProposalBanner
                key={p.id}
                summary={p.summary}
                onApprove={() => approveProposal(p.id)}
                onReject={() => dismissProposal(p.id)}
              />
            ))}
          </AnimatePresence>
          {reviewError ? (
            <p className="text-xs text-destructive">{reviewError}</p>
          ) : null}

          <StatCard
            label="Total committed (all rounds)"
            value={usd(committed.total)}
            sub={
              committed.total === 0
                ? "No checks recorded yet"
                : `${usdCompact(committed.safe)} SAFE · ${usdCompact(
                    committed.priced,
                  )} priced`
            }
          />
          <StatCard
            label="Post-money"
            value={postMoney == null ? "Not priced" : usdCompact(postMoney)}
            sub={
              lastPriced
                ? `Last priced round · ${lastPriced.name}`
                : "Set a priced round to see post-money"
            }
          />

          {/* Founder ownership is the one number the founder anchors on — accent
              it and group the team-floor verdict directly beneath it. */}
          <StatCard
            label="Founder % final"
            value={pct(founderFinal)}
            sub="Lead founder, fully diluted"
            accent
          />
          <StatCard
            label={`Team ≥ ${pct(teamFloor, 0)}?`}
            value={
              <span className="flex items-center gap-2">
                {pct(teamFinal)}
                <Badge variant={teamMeets ? "default" : "destructive"}>
                  {teamMeets ? `Above ${pct(teamFloor, 0)}` : `Below ${pct(teamFloor, 0)}`}
                </Badge>
              </span>
            }
            sub="Founders + co-founders combined"
          />
        </aside>
      </div>

      {/* Destructive round removal — confirmed in-app, never a native dialog. */}
      <Dialog
        open={removalTarget != null}
        onOpenChange={(open) => {
          if (!open) setRemovalTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removalRound ? `"${removalRound.name}"` : "round"}?</DialogTitle>
            <DialogDescription>
              {removalCount > 0
                ? `This also removes ${removalCount} investment${
                    removalCount === 1 ? "" : "s"
                  } in this round. This can't be undone here.`
                : "This can't be undone here."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemovalTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmRemoveRound}>
              Remove round
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
