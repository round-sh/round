import type { OutreachContextManifest } from "@/lib/crm/outreach-context";

/** A pending `outreach.draft` proposal, shaped server-side for the review queue. */
export type OutreachDraftProposal = {
  id: number;
  investorId: number | null;
  investorName: string | null;
  logoSrc: string | null;
  kind: string | null;
  summary: string;
  subject: string | null;
  body: string | null;
  /** What the agent used to write this — counts, freshness, gaps (display-only). */
  context: OutreachContextManifest | null;
  /** The last regenerate steer the founder gave, if any. */
  lastInstruction: string | null;
  impactLabel: string | null;
  createdAt: string | null;
};

/** A saved outreach draft row in an investor's library. */
export type SavedDraft = {
  id: number;
  kind: string | null;
  subject: string | null;
  body: string | null;
  status: string;
  createdAt: string | null;
};

/** Saved drafts grouped under one investor. */
export type SavedDraftGroup = {
  investorId: number;
  investorName: string;
  logoSrc: string | null;
  impactLabel: string | null;
  drafts: SavedDraft[];
};
