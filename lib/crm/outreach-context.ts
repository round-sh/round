import { desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { contacts, investorSignals, investors, meetings, objections, scenarios, type Investor } from "@/db/schema";
import { readProductContext } from "@/lib/ai/product-context";
import type { OutreachContext, OutreachKind } from "@/lib/ai/outreach-email";
import { parseDbDate } from "@/lib/crm/dates";
import { activeScenario, liveRaise } from "@/lib/round/raise";

/**
 * One place to assemble everything an outreach draft is generated from — and to
 * describe it back to the founder. Both `createOutreachProposal` (first draft)
 * and `regenerateOutreachDraft` call this, so the prompt inputs and the review
 * card's "what the agent used" panel can never drift apart.
 *
 * Returns the `OutreachContext` the model consumes AND a display-only manifest:
 * counts, latest dates, a stale-signals flag, and the founder-facing `gaps` that
 * answer "do we have the right signals to write this?" — each gap is a concrete
 * next move (refresh Exa, add company docs) the founder can act on. Server-only.
 */

/** Exa signals older than this read as stale — worth a refresh before drafting. */
const SIGNAL_STALE_DAYS = 14;

export type OutreachContextManifest = {
  signals: { count: number; latest: string | null; stale: boolean };
  meetings: { count: number; latest: string | null };
  objections: { count: number };
  companyDocs: { present: boolean; files: string[] };
  round: { name: string | null };
  /** The person the draft is addressed to, when one was picked. */
  recipient: { name: string; role: string | null } | null;
  /** Founder-facing gaps — what's thin or missing, phrased as a next move. */
  gaps: string[];
};

export type GatheredOutreachContext = {
  investor: Investor;
  ctx: OutreachContext;
  manifest: OutreachContextManifest;
};

function daysSince(iso: string | null, now: Date): number | null {
  const when = parseDbDate(iso);
  if (!when) return null;
  return Math.floor((now.getTime() - when.getTime()) / 86_400_000);
}

/**
 * Gather the context for one investor's outreach draft. Returns null if the
 * investor doesn't exist. `instruction` is an optional regenerate steer that
 * rides into the prompt; it does not affect the manifest.
 */
export function gatherOutreachContext(
  investorId: number,
  kind: OutreachKind,
  instruction?: string,
  now: Date = new Date(),
  recipientContactId?: number,
): GatheredOutreachContext | null {
  const investor = db.select().from(investors).where(eq(investors.id, investorId)).get();
  if (!investor) return null;

  // Resolve the chosen recipient — must belong to this org, else ignored.
  let recipient: { name: string; role: string | null } | null = null;
  if (recipientContactId != null) {
    const c = db.select().from(contacts).where(eq(contacts.id, recipientContactId)).get();
    if (c && c.investorId === investorId) recipient = { name: c.name, role: c.role };
  }

  const investorMeetings = db
    .select()
    .from(meetings)
    .where(eq(meetings.investorId, investorId))
    .orderBy(desc(meetings.date))
    .all();
  const investorObjections = db
    .select()
    .from(objections)
    .where(eq(objections.investorId, investorId))
    .orderBy(desc(objections.createdAt))
    .all();
  const signals = db
    .select()
    .from(investorSignals)
    .where(eq(investorSignals.investorId, investorId))
    .orderBy(desc(investorSignals.publishedAt))
    .all();
  const live = liveRaise(activeScenario(db.select().from(scenarios).all()));
  const product = readProductContext();

  const ctx: OutreachContext = {
    kind,
    roundName: live.round?.name ?? null,
    gap: Math.max(0, live.fill.target - live.fill.secured),
    meetings: investorMeetings,
    objections: investorObjections,
    signals,
    recipient: recipient ?? undefined,
    instruction,
  };

  // Signals are stale when there are none, or the last Exa fetch is older than
  // the window (a manual-only signal set with no fetch stamp reads as stale too).
  const fetchAge = daysSince(investor.signalsFetchedAt, now);
  const signalsStale = signals.length === 0 || fetchAge === null || fetchAge > SIGNAL_STALE_DAYS;

  const gaps: string[] = [];
  if (!product.text) {
    gaps.push("No company docs in workspace — add company/*.md so the email can cite real product specifics.");
  }
  if (signals.length === 0) {
    gaps.push("No investor signals yet — refresh from Exa for a timely, specific hook.");
  } else if (signalsStale) {
    gaps.push("Investor signals may be stale — refresh from Exa before sending.");
  }
  if (kind === "follow-up" && investorMeetings.length === 0) {
    gaps.push("Follow-up with no logged meeting to reference — the draft can't recall a specific conversation.");
  }

  const manifest: OutreachContextManifest = {
    signals: {
      count: signals.length,
      latest: signals[0]?.publishedAt ?? null,
      stale: signalsStale,
    },
    meetings: {
      count: investorMeetings.length,
      latest: investorMeetings[0]?.date ?? null,
    },
    objections: { count: investorObjections.length },
    companyDocs: { present: Boolean(product.text), files: product.files },
    round: { name: live.round?.name ?? null },
    recipient,
    gaps,
  };

  return { investor, ctx, manifest };
}
