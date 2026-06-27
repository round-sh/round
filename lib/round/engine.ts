import type {
  CategoryRollup,
  Holder,
  HolderKind,
  Investment,
  ReturnRow,
  RoundModel,
  ScenarioInput,
  StageRef,
} from "./types";
import { DEFAULT_BURDEN_PCT } from "./constants";
import { raisingRoundId } from "./select";

/**
 * The founder-studio engine. Pure and N-round: it walks the ordered rounds and
 * produces an itemized cap table (per named holder, per stage), exit returns,
 * burn/runway, and founder outcomes. SAFEs convert into the pre-new-money cap at
 * the next priced round (post-money SAFEs dilute common, not each other); pool
 * top-ups are pre-money (founders eat them).
 */

interface LedgerEntry {
  key: string;
  label: string;
  kind: HolderKind;
  roundName?: string;
  investmentId?: number;
  invested: number | null;
  shares: number;
  bornStage: number; // first stage index where the holder exists
  exitYears: number; // years from this holder's round to exit (for IRR)
}

const sortByOrder = <T extends { sortOrder?: number }>(xs: T[]) =>
  xs.slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

function safeFraction(inv: Investment, postMoneyVal: number): number {
  const cap = inv.valuationCap && inv.valuationCap > 0 ? inv.valuationCap : postMoneyVal;
  const discount = inv.discount ?? 0;
  // Post-money SAFE owns amount / min(cap, round post-money); a discount lowers the
  // effective conversion valuation (investor takes the better of the two).
  const effective = Math.min(cap, postMoneyVal * (1 - discount));
  return inv.amount / (effective > 0 ? effective : postMoneyVal);
}

export function runModel(s: ScenarioInput): RoundModel {
  const rounds = sortByOrder(s.rounds);
  const pricedRoundsOrdered = rounds.filter((r) => r.kind === "priced");
  const firstPricedId = pricedRoundsOrdered[0]?.id ?? null;

  const ledger = new Map<string, LedgerEntry>();
  const stages: StageRef[] = [{ roundId: "today", label: "Today" }];
  const snapshots: Map<string, number>[] = [];
  const pricedMeta: RoundModel["pricedRounds"] = [];

  // --- Today: founders + initial unallocated pool ---
  for (const [i, f] of sortByOrder(s.founders).entries()) {
    const key = `founder-${i}`;
    ledger.set(key, {
      key,
      label: f.name,
      kind: f.kind === "cofounder" ? "cofounder" : "founder",
      invested: null,
      shares: f.shares,
      bornStage: 0,
      exitYears: 0,
    });
  }
  ledger.set("pool", { key: "pool", label: "Unallocated pool", kind: "pool", invested: null, shares: s.initialPoolShares, bornStage: 0, exitYears: 0 });
  ledger.set("esop", { key: "esop", label: "Granted options (ESOP)", kind: "esop", invested: null, shares: 0, bornStage: 0, exitYears: 0 });

  const snapshot = () => {
    const m = new Map<string, number>();
    for (const e of ledger.values()) m.set(e.key, e.shares);
    snapshots.push(m);
  };
  snapshot(); // today

  const total = () => {
    let t = 0;
    for (const e of ledger.values()) t += e.shares;
    return t;
  };

  const grants = sortByOrder(s.grants);
  const allInvestments = sortByOrder(s.investments);
  let outstandingSafes: Investment[] = [];
  let safeConversionPct = 0;
  let holderSeq = 0; // monotonic, guarantees unique holder keys regardless of row ids

  for (const round of rounds) {
    const roundInvestments = allInvestments.filter((inv) => inv.roundId === round.id);

    if (round.kind === "safe") {
      outstandingSafes.push(...roundInvestments);
      continue;
    }

    // ----- Priced round -----
    const postMoneyVal = round.postMoneyVal && round.postMoneyVal > 0 ? round.postMoneyVal : 1;
    const stageIndex = stages.length;
    const exitYears = round.yearsToExit ?? 5.5;

    // 1) Interval grants struck entering this round (or before the first priced round if beforeRoundId is null).
    const grantsHere = grants.filter((g) =>
      g.beforeRoundId != null ? g.beforeRoundId === round.id : round.id === firstPricedId,
    );
    const preGrantTotal = total();
    let grantedShares = 0;
    for (const g of grantsHere) grantedShares += (g.equityPctEach ?? 0) * (g.count ?? 0) * preGrantTotal;
    if (grantedShares > 0) {
      const esop = ledger.get("esop")!;
      esop.shares += grantedShares;
      const pool = ledger.get("pool")!;
      pool.shares = Math.max(0, pool.shares - grantedShares);
    }

    // 2) SAFE conversion + new money solve.
    const refresh = round.poolRefreshTargetPct != null && round.poolRefreshTargetPct > 0;
    const poolTarget = refresh ? round.poolRefreshTargetPct! : 0;
    const pool = ledger.get("pool")!;

    let base = 0;
    for (const e of ledger.values()) {
      if (e.key === "pool" && refresh) continue; // refresh replaces the old pool
      base += e.shares;
    }

    const safeFractions = outstandingSafes.map((inv) => ({ inv, f: safeFraction(inv, postMoneyVal) }));
    const safeSum = safeFractions.reduce((a, b) => a + b.f, 0);
    if (safeSum > 0) safeConversionPct = safeSum;

    // Clamp denominators to a tiny positive floor so an over-subscribed round
    // (SAFEs converting to >100%, or new money + pool refresh ≥ post) can never
    // produce negative share counts.
    const tConv = base / Math.max(1e-9, 1 - safeSum);

    const newMoney = roundInvestments.reduce((a, inv) => a + inv.amount, 0);
    const newPct = newMoney / postMoneyVal;

    const tPost = tConv / Math.max(1e-9, 1 - newPct - poolTarget);
    const price = tPost > 0 ? postMoneyVal / tPost : 0;

    // 3) Convert SAFEs to named holders.
    for (const { inv, f } of safeFractions) {
      const key = `inv-${holderSeq++}-safe`;
      ledger.set(key, {
        key,
        label: inv.investor,
        kind: "investor",
        roundName: round.name,
        investmentId: inv.id,
        invested: inv.amount,
        shares: f * tConv,
        bornStage: stageIndex,
        exitYears,
      });
    }
    outstandingSafes = [];

    // 4) New equity investors this round.
    for (const inv of roundInvestments) {
      const key = `inv-${holderSeq++}`;
      ledger.set(key, {
        key,
        label: inv.investor,
        kind: "investor",
        roundName: round.name,
        investmentId: inv.id,
        invested: inv.amount,
        shares: tPost > 0 ? (inv.amount / postMoneyVal) * tPost : 0,
        bornStage: stageIndex,
        exitYears,
      });
    }

    // 5) Pool refresh.
    if (refresh) pool.shares = poolTarget * tPost;

    // 6) Founder secondary at this round.
    const secPct = round.founderSecondaryPct ?? 0;
    if (secPct > 0) {
      let soldShares = 0;
      for (const e of ledger.values()) {
        if (e.kind === "founder" || e.kind === "cofounder") {
          const sold = secPct * e.shares;
          e.shares -= sold;
          soldShares += sold;
        }
      }
      if (soldShares > 0) {
        const sec = ledger.get("secondary") ?? {
          key: "secondary",
          label: "Secondary buyer",
          kind: "secondary" as HolderKind,
          invested: null,
          shares: 0,
          bornStage: stageIndex,
          exitYears,
        };
        sec.shares += soldShares;
        ledger.set("secondary", sec);
      }
    }

    stages.push({ roundId: round.id, label: round.name });
    pricedMeta.push({ roundId: round.id, name: round.name, pricePerShare: price, postMoneyVal });
    snapshot();
  }

  const nStages = stages.length;
  const totals = snapshots.map((m) => {
    let t = 0;
    for (const v of m.values()) t += v;
    return t;
  });

  // ----- Build itemized holders -----
  const holders: Holder[] = [];
  for (const e of ledger.values()) {
    const shares = snapshots.map((m) => m.get(e.key) ?? 0);
    const pct = shares.map((sh, i) => (totals[i] > 0 ? sh / totals[i] : 0));
    holders.push({ key: e.key, label: e.label, kind: e.kind, roundName: e.roundName, investmentId: e.investmentId, invested: e.invested, shares, pct });
  }
  holders.sort((a, b) => holderRank(a.kind) - holderRank(b.kind) || b.pct[nStages - 1] - a.pct[nStages - 1]);

  const finalIdx = nStages - 1;
  const ownership = (kind: HolderKind, stage = finalIdx) =>
    holders.filter((h) => h.kind === kind).reduce((a, h) => a + h.pct[stage], 0);

  // ----- Returns at exit -----
  const returns: ReturnRow[] = holders.map((h) => {
    const ledgerEntry = ledger.get(h.key)!;
    return returnRow(h, ledgerEntry.exitYears, s);
  });
  const returnsTotal = returns.reduce(
    (acc, r) => ({
      invested: acc.invested + (r.invested ?? 0),
      gross: acc.gross + r.gross,
      fees: acc.fees + r.fees,
      debt: acc.debt + r.debt,
      tax: acc.tax + r.tax,
      qsbsSaved: acc.qsbsSaved + r.qsbsSaved,
      net: acc.net + r.net,
    }),
    { invested: 0, gross: 0, fees: 0, debt: 0, tax: 0, qsbsSaved: 0, net: 0 },
  );

  // ----- Use of funds (burn / runway / category rollup) -----
  const useOfFunds = computeUseOfFunds(s);

  // ----- Founder outcomes -----
  const bridge = stages.map((st, i) => ({
    stage: st.label,
    teamPct: ownership("founder", i) + ownership("cofounder", i),
    founderPct: ownership("founder", i),
  }));
  const founderPctFinal = ownership("founder");
  const cofounderPctFinal = ownership("cofounder");

  const founderSharesToday = holders.filter((h) => h.kind === "founder").reduce((a, h) => a + h.shares[0], 0);
  const lastPrice = pricedMeta.at(-1)?.pricePerShare ?? 0;
  const lastPostVal = pricedMeta.at(-1)?.postMoneyVal ?? 0;
  const tFinal = totals[finalIdx] || 1;
  const secondarySensitivity = [0.05, 0.1, 0.15, 0.2].map((sellPct) => {
    const sharesSold = sellPct * founderSharesToday;
    return { sellPct, sharesSold, cash: sharesSold * lastPrice, founderPctRetained: (founderSharesToday * (1 - sellPct)) / tFinal };
  });

  const secondaryHolder = holders.find((h) => h.kind === "secondary");
  const founderSecondaryCash = secondaryHolder ? secondaryHolder.shares[finalIdx] * lastPrice : 0;

  return {
    stages,
    totals,
    pricedRounds: pricedMeta,
    safePct: safeConversionPct,
    holders,
    returns,
    returnsTotal,
    useOfFunds,
    founder: {
      bridge,
      founderPctFinal,
      cofounderPctFinal,
      teamPctFinal: founderPctFinal + cofounderPctFinal,
      // Two honest numbers, never substituted for each other: the founder's
      // paper value at the last priced round, and their value at the modeled
      // exit. With no priced round, last-round value collapses to the exit value.
      founderRetainedValueAtExit: founderPctFinal * s.exitValuation,
      founderRetainedValueLastRound: founderPctFinal * (lastPostVal || s.exitValuation),
      founderSecondaryCash,
      secondarySensitivity,
    },
  };
}

function holderRank(kind: HolderKind): number {
  return ["founder", "cofounder", "secondary", "investor", "esop", "pool"].indexOf(kind);
}

function returnRow(h: Holder, exitYears: number, s: ScenarioInput): ReturnRow {
  // Exit waterfall (pro-rata by ownership): sale price, then everything senior to
  // or on top of the equity split — debt (paid first), deal fees, then per-holder
  // capital-gains tax. What's left is real cash in the holder's pocket.
  const finalPct = h.pct[h.pct.length - 1];
  const gross = finalPct * s.exitValuation;
  const debt = finalPct * s.debtPayoff; // holder's pro-rata share of senior debt payoff
  const fees = gross * (s.txnFeePct + s.serviceFeePct); // combined transaction + service fees
  const basis = h.invested ?? 0;
  const proceeds = Math.max(0, gross - debt - fees); // amount realized (floored at 0)
  const gain = Math.max(0, proceeds - basis);
  const excluded = s.applyQsbs ? Math.min(gain, Math.max(s.qsbsCapPerHolder, 10 * basis)) : 0;
  const taxableGain = Math.max(0, gain - excluded);
  const tax = taxableGain * s.capGainsTaxPct;
  const qsbsSaved = excluded * s.capGainsTaxPct; // tax this holder avoids via QSBS
  const net = proceeds - tax; // = gross − debt − fees − tax (when not floored)
  const hasBasis = h.invested != null && h.invested > 0;
  return {
    key: h.key,
    label: h.label,
    kind: h.kind,
    roundName: h.roundName,
    invested: h.invested,
    finalPct,
    gross,
    fees,
    debt,
    tax,
    qsbsSaved,
    net,
    moic: hasBasis ? gross / h.invested! : null,
    netMoic: hasBasis ? net / h.invested! : null,
    irr: hasBasis && exitYears > 0 ? Math.pow(net / h.invested!, 1 / exitYears) - 1 : null,
  };
}

function computeUseOfFunds(s: ScenarioInput): RoundModel["useOfFunds"] {
  // Null burden bills at the standard default; explicit 0 = deliberately
  // unburdened. Mirrors lib/round/select.ts#spendMonthly.
  const monthlyOf = (row: (typeof s.spend)[number]) =>
    row.kind === "headcount"
      ? (((row.count ?? 0) * (row.salaryEach ?? 0)) / 12) *
        (1 + (row.burdenPct ?? DEFAULT_BURDEN_PCT))
      : row.monthlyAmount ?? 0;

  // Effective budget: the checks in the round currently being raised (any round
  // kind — SAFE or priced), or the manual override. When every target is filled,
  // fall back to the last round that has checks so the budget never snaps to $0.
  const liveId = raisingRoundId(s.rounds, s.investments);
  const budgetRoundId =
    liveId ??
    sortByOrder(s.rounds)
      .reverse()
      .find((r) => s.investments.some((inv) => inv.roundId === r.id))?.id ??
    null;
  const raisedCash = s.investments.reduce(
    (sum, inv) => (inv.roundId === budgetRoundId ? sum + inv.amount : sum),
    0,
  );
  const budget = s.budgetFollowsRaise ? raisedCash : s.totalBudget;

  const rows = sortByOrder(s.spend).map((r) => ({
    category: r.category,
    kind: r.kind,
    monthly: monthlyOf(r),
    start: Math.max(1, Math.round(r.startMonth ?? 1)),
  }));
  const activeBurn = (month: number) => rows.reduce((a, r) => a + (month >= r.start ? r.monthly : 0), 0);
  const monthlyBurn = rows.reduce((a, r) => a + r.monthly, 0); // steady-state (all active)

  // Cost of the first 12 months of the plan (staggered starts bill fewer months) —
  // the spend side of the "does the budget cover a year?" comparison. Over-runway
  // totals can't serve here: they reconcile to the budget by construction.
  const plan12moCost = rows.reduce((a, r) => a + r.monthly * Math.max(0, 12 - (r.start - 1)), 0);

  // Runway = the month cumulative spend crosses the budget (handles staggered starts).
  let runwayMonths = 0;
  if (monthlyBurn > 0 && budget > 0) {
    let cum = 0;
    for (let month = 1; month <= 1200; month++) {
      const b = activeBurn(month);
      if (cum + b >= budget) {
        runwayMonths = month - 1 + (b > 0 ? (budget - cum) / b : 1);
        break;
      }
      cum += b;
      runwayMonths = month;
    }
  }

  const byCat = new Map<string, { monthly: number; total: number; kinds: Set<string> }>();
  for (const r of rows) {
    const c = byCat.get(r.category) ?? { monthly: 0, total: 0, kinds: new Set() };
    c.monthly += r.monthly;
    // Spend over the runway runs from this line's start month, so late starts
    // bill fewer months. Summed across categories this reconciles to the budget.
    c.total += r.monthly * Math.max(0, runwayMonths - (r.start - 1));
    c.kinds.add(r.kind);
    byCat.set(r.category, c);
  }
  const categories: CategoryRollup[] = [...byCat.entries()].map(([category, v]) => ({
    category,
    monthly: v.monthly,
    total: v.total,
    pctOfBurn: monthlyBurn > 0 ? v.monthly / monthlyBurn : 0,
    kinds: [...v.kinds] as CategoryRollup["kinds"],
  }));

  const months = Math.max(1, Math.ceil(runwayMonths));
  let running = 0;
  const schedule = Array.from({ length: months }, (_, idx) => {
    const month = idx + 1;
    const burn = activeBurn(month);
    running += burn;
    const cumulative = Math.min(budget, running);
    return { month, total: burn, cumulative, remaining: Math.max(0, budget - cumulative) };
  });

  return { budget, raisedCash, monthlyBurn, runwayMonths, plan12moCost, categories, schedule };
}

