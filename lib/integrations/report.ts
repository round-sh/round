import type { MatchResult } from "./match";

/**
 * Common result shape for external meeting syncs (Granola, Cal.com), consumed
 * by the CLI to print the dry-run/live table.
 */

export type SyncedItem = {
  externalId: string;
  title: string;
  date: string;
  match: MatchResult;
  /** Set on live runs; absent in --dry-run. */
  proposalId?: number;
};

export type UnmatchedItem = { externalId: string; title: string; date: string };

export type SyncReport = {
  scanned: number;
  skippedKnown: number;
  proposed: SyncedItem[];
  unmatched: UnmatchedItem[];
};
