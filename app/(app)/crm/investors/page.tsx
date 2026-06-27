import { asc, sql } from "drizzle-orm";

import { InvestorsClient } from "@/components/crm/investors/investors-client";
import type { InvestorRow } from "@/components/crm/investors/investors-table";
import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { db } from "@/db";
import { contacts, investors } from "@/db/schema";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { listPendingProposals, payloadInvestorId } from "@/lib/agent/proposals";
import { hasExaKey } from "@/lib/signals/exa";

export const dynamic = "force-dynamic";

export default async function InvestorsPage() {
  const rows = await db
    .select()
    .from(investors)
    .orderBy(sql`${investors.rank} IS NULL`, asc(investors.rank), asc(investors.name))
    .all();

  // One pass over the pending queue → the set of investors with an open
  // proposal (enrichment update, synced meeting, follow-up). Keeps the client
  // DTO serializable and avoids a per-row query just to badge agent provenance.
  const pendingInvestorIds = new Set<number>();
  for (const p of listPendingProposals()) {
    try {
      const id = payloadInvestorId(p.kind, JSON.parse(p.payload) as Record<string, unknown>);
      if (id != null) pendingInvestorIds.add(id);
    } catch {
      /* skip unparseable payloads */
    }
  }

  // Structured people per org → compact chips in the Contact column. One query,
  // grouped, primary first; the column falls back to the legacy `contact` prose
  // for orgs that have no contacts row yet.
  const peopleByInvestor = new Map<number, { name: string; email: string | null }[]>();
  for (const c of db.select().from(contacts).orderBy(asc(contacts.id)).all()) {
    const list = peopleByInvestor.get(c.investorId) ?? [];
    if (c.primary) list.unshift({ name: c.name, email: c.email });
    else list.push({ name: c.name, email: c.email });
    peopleByInvestor.set(c.investorId, list);
  }

  const dtos: InvestorRow[] = rows.map((row) => ({
    id: row.id,
    rank: row.rank,
    tier: row.tier,
    name: row.name,
    type: row.type,
    contact: row.contact,
    people: peopleByInvestor.get(row.id) ?? [],
    website: row.website,
    link: row.link,
    linkedin: row.linkedin,
    xHandle: row.xHandle,
    checkSize: row.checkSize,
    fundVintage: row.fundVintage,
    fit: row.fit,
    about: row.about,
    whyFit: row.whyFit,
    notes: row.notes,
    status: row.status,
    starred: row.starred,
    lastContactAt: row.lastContactAt,
    nextActionDueAt: row.nextActionDueAt,
    nextAction: row.nextAction,
    committedAmount: row.committedAmount,
    signalsFetchedAt: row.signalsFetchedAt,
    hasPendingProposal: pendingInvestorIds.has(row.id),
    logoSrc: resolveLogoSrc(row.logo),
  }));

  return (
    <InvestorsClient
      rows={dtos}
      capabilities={{ exa: hasExaKey(), anthropic: hasAnthropicKey() }}
    />
  );
}
