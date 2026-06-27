import { asc, desc } from "drizzle-orm";

import { resolveLogoSrc } from "@/components/investors/investor-avatar";
import { OutreachClient, type OutreachDraftProposal, type SavedDraftGroup } from "@/components/crm/outreach/outreach-client";
import { db } from "@/db";
import { contacts, investors, meetings, outreachDrafts, scenarios } from "@/db/schema";
import { listPendingProposals, payloadInvestorId } from "@/lib/agent/proposals";
import type { OutreachContextManifest } from "@/lib/crm/outreach-context";
import { buildOutreachSignals, type OutreachSignal } from "@/lib/crm/outreach-signals";
import { impactLabel } from "@/lib/crm/task-impact";
import { activeScenario, liveRaise } from "@/lib/round/raise";

export const dynamic = "force-dynamic";

export default async function OutreachPage() {
  const now = new Date();

  // One parallel-ish load of everything the worklist reads.
  const investorRows = await db.select().from(investors).all();
  const meetingRows = await db.select().from(meetings).all();
  const draftRows = await db
    .select()
    .from(outreachDrafts)
    .orderBy(desc(outreachDrafts.createdAt))
    .all();
  const scenarioRows = await db.select().from(scenarios).all();

  const live = liveRaise(activeScenario(scenarioRows));
  const raise = {
    roundName: live.round?.name ?? null,
    gap: Math.max(0, live.fill.target - live.fill.secured),
    inConversation: investorRows.filter((r) =>
      ["Replied", "Meeting set", "Met", "Diligence", "Term sheet"].includes(r.status),
    ).length,
  };

  const investorById = new Map(
    investorRows.map((r) => [
      r.id,
      {
        name: r.name,
        logoSrc: resolveLogoSrc(r.logo),
        status: r.status,
        committedAmount: r.committedAmount,
        checkSize: r.checkSize,
      },
    ]),
  );

  // Pending agent-drafted emails awaiting review — read the proposals table ONCE
  // and reuse it for both the review queue and the owed-outreach suppression set.
  // Payload is stored as JSON text, so parse defensively and skip malformed rows.
  const pendingOutreach = listPendingProposals().filter((p) => p.kind === "outreach.draft");

  const proposals: OutreachDraftProposal[] = pendingOutreach
    .map((p): OutreachDraftProposal | null => {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(p.payload) as Record<string, unknown>;
      } catch {
        return null;
      }
      const investorId = payloadInvestorId(p.kind, payload);
      const inv = investorId != null ? investorById.get(investorId) : undefined;
      const draft = (payload.draft as Record<string, unknown>) ?? {};
      return {
        id: p.id,
        investorId: investorId ?? null,
        investorName: inv?.name ?? null,
        logoSrc: inv?.logoSrc ?? null,
        kind: (draft.kind as string) ?? null,
        summary: p.summary,
        subject: (draft.subject as string) ?? null,
        body: (draft.body as string) ?? null,
        context: (draft.context as OutreachContextManifest) ?? null,
        lastInstruction: (draft.lastInstruction as string) ?? null,
        impactLabel: inv
          ? impactLabel({
              investorStatus: inv.status,
              committedAmount: inv.committedAmount,
              checkSize: inv.checkSize,
            })
          : null,
        createdAt: p.createdAt ?? null,
      };
    })
    .filter((p): p is OutreachDraftProposal => p !== null);

  // Investors with an ask already in flight — the owed-outreach lane skips them.
  const proposedInvestorIds = new Set<number>(
    proposals.map((p) => p.investorId).filter((id): id is number => id != null),
  );

  // Owed outreach — deterministic signals, no LLM call.
  const baseSignals = buildOutreachSignals(now, investorRows, meetingRows, draftRows, proposedInvestorIds);

  // Attach each org's people (primary first) so the owed row can pick a recipient.
  const contactRows = await db.select().from(contacts).orderBy(asc(contacts.id)).all();
  const contactsByInvestor = new Map<number, OutreachSignal["recipients"]>();
  for (const c of contactRows) {
    const list = contactsByInvestor.get(c.investorId) ?? [];
    const entry = { id: c.id, name: c.name, role: c.role, primary: c.primary };
    if (c.primary) list!.unshift(entry);
    else list!.push(entry);
    contactsByInvestor.set(c.investorId, list);
  }
  const signals = baseSignals.map((s) => ({ ...s, recipients: contactsByInvestor.get(s.investorId) ?? [] }));

  // Saved drafts, grouped by investor (the library).
  const groupMap = new Map<number, SavedDraftGroup>();
  for (const d of draftRows) {
    if (d.investorId == null) continue;
    const inv = investorById.get(d.investorId);
    if (!inv) continue;
    let group = groupMap.get(d.investorId);
    if (!group) {
      group = {
        investorId: d.investorId,
        investorName: inv.name,
        logoSrc: inv.logoSrc,
        impactLabel: impactLabel({
          investorStatus: inv.status,
          committedAmount: inv.committedAmount,
          checkSize: inv.checkSize,
        }),
        drafts: [],
      };
      groupMap.set(d.investorId, group);
    }
    group.drafts.push({
      id: d.id,
      kind: d.kind,
      subject: d.subject,
      body: d.body,
      status: d.status,
      createdAt: d.createdAt ?? null,
    });
  }
  const savedGroups = [...groupMap.values()];

  return (
    <OutreachClient
      signals={signals}
      proposals={proposals}
      savedGroups={savedGroups}
      raise={raise}
    />
  );
}
