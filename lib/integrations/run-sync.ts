import { db } from "../../db";
import { contacts, investors } from "../../db/schema";
import {
  buildInvestorIndex,
  matchInvestor,
  type ExternalMeeting,
  type InvestorIndex,
  type MatchResult,
} from "./match";
import type { SyncedItem, SyncReport } from "./report";

/**
 * Generic external-meeting sync runner. The Granola, Cal.com and MatCap syncs
 * all share the same skeleton:
 *
 *   1. fetch external items, count what was scanned
 *   2. drop items already accounted for (dedupe) — either up front or per item
 *   3. build the investor index once
 *   4. for each surviving item: derive (externalId, title, date) + an
 *      {@link ExternalMeeting}, run the matcher, and route the result into the
 *      report (skipped / unmatched / proposed), creating a proposal on live runs
 *   5. return the canonical {@link SyncReport}
 *
 * The variation between the three syncs is expressed entirely through this
 * config — the loop itself never forks. The big axis of variation is how a
 * matched / unmatched item is *disposed*: Granola and Cal.com filter known ids
 * up front and bucket non-matches as `unmatched`; MatCap dedupes inside the loop
 * (with different id sets for matched vs new prospects) and turns a non-match
 * into a proposed `investors.add` rather than an unmatched row. The {@link dispose}
 * hook covers both.
 */

/**
 * Per-item context handed to the matcher and the dispose hook. `data` carries
 * any source-derived state computed in {@link RunSyncConfig.toContext} (e.g. the
 * detail-fetched note) through to {@link RunSyncConfig.dispose}, so an item is
 * fetched/parsed once per run.
 */
export type SyncItemContext<TItem, TData = undefined> = {
  item: TItem;
  externalId: string;
  title: string;
  date: string;
  external: ExternalMeeting;
  data: TData;
};

/**
 * What to do with one item once it has been matched (or not). Returned by the
 * {@link RunSyncConfig.dispose} hook so the generic loop stays uniform.
 *
 *   - `skip`     — already known; increments `skippedKnown`, no report entry
 *   - `unmatched`— no investor; appended to `report.unmatched`
 *   - `propose`  — append `item` (built by the caller) to `report.proposed`,
 *                  and on a live run call `createProposal` to set `proposalId`
 */
export type Disposition =
  | { type: "skip" }
  | { type: "unmatched" }
  | {
      type: "propose";
      item: SyncedItem;
      /** Creates the proposal(s) and returns the primary proposal id. Live runs only. */
      createProposal: () => number;
    };

export type RunSyncConfig<TItem, TData = undefined> = {
  source: "granola" | "calcom" | "matcap";
  dryRun: boolean;

  /** Fetch the external items to consider this run. */
  fetchItems: () => Promise<TItem[]>;

  /** Total scanned, reported as `report.scanned`. Defaults to the fetched count. */
  scannedCount?: (items: TItem[]) => number;

  /**
   * Narrow the fetched items to the ones the loop should walk, returning the
   * survivors plus how many were dropped as already-known (added to
   * `report.skippedKnown`). Defaults to passing everything through with 0 skips
   * (sources that dedupe inside the loop via {@link dispose}).
   */
  prefilter?: (items: TItem[]) => { candidates: TItem[]; skippedKnown: number };

  /**
   * Derive the per-item context (id, title, date, matcher input, and any carried
   * `data`) from an item. May be async — Granola fetches the full note here, and
   * only for surviving candidates, so known notes are never detail-fetched.
   */
  toContext: (
    item: TItem,
  ) =>
    | Omit<SyncItemContext<TItem, TData>, "item">
    | Promise<Omit<SyncItemContext<TItem, TData>, "item">>;

  /**
   * Decide what to do with an item given its match result (null = no investor):
   * skip it as known, bucket it as unmatched, or propose it. The caller builds
   * the `SyncedItem` and the proposal-creation closure for the `propose` case,
   * since the proposal payload differs per source.
   */
  dispose: (
    ctx: SyncItemContext<TItem, TData>,
    match: MatchResult | null,
  ) => Disposition;
};

/** Build the shared investor index (orgs + structured contacts) once per run. */
function buildIndex(): InvestorIndex {
  return buildInvestorIndex(
    db.select().from(investors).all(),
    db.select().from(contacts).all(),
  );
}

export async function runSync<TItem, TData = undefined>(
  config: RunSyncConfig<TItem, TData>,
): Promise<SyncReport> {
  const items = await config.fetchItems();
  const scanned = config.scannedCount ? config.scannedCount(items) : items.length;

  const { candidates, skippedKnown } = config.prefilter
    ? config.prefilter(items)
    : { candidates: items, skippedKnown: 0 };

  const report: SyncReport = {
    scanned,
    skippedKnown,
    proposed: [],
    unmatched: [],
  };
  if (candidates.length === 0) return report;

  const index = buildIndex();

  for (const item of candidates) {
    const base = await config.toContext(item);
    const ctx: SyncItemContext<TItem, TData> = { item, ...base };

    const match = matchInvestor(ctx.external, index);
    const disposition = config.dispose(ctx, match);

    switch (disposition.type) {
      case "skip":
        report.skippedKnown += 1;
        break;
      case "unmatched":
        report.unmatched.push({
          externalId: ctx.externalId,
          title: ctx.title,
          date: ctx.date,
        });
        break;
      case "propose": {
        const proposed = disposition.item;
        if (!config.dryRun) proposed.proposalId = disposition.createProposal();
        report.proposed.push(proposed);
        break;
      }
    }
  }

  return report;
}
