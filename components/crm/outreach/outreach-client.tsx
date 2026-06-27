"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";

import { InvestorSheet } from "@/components/crm/investor-sheet/investor-sheet";
import { SectionCard } from "@/components/round/section-card";
import type { OutreachSignal } from "@/lib/crm/outreach-signals";
import { usdCompact } from "@/lib/format";
import { riseVariants, staggerContainer } from "@/lib/motion";

import { DraftLibraryGroup } from "./draft-library";
import { OutreachEmpty, type OutreachRaise } from "./outreach-empty";
import { OwedRow } from "./owed-row";
import { ReviewCard } from "./review-card";
import type { OutreachDraftProposal, SavedDraftGroup } from "./types";

export type { OutreachDraftProposal, SavedDraft, SavedDraftGroup } from "./types";

/**
 * The Outreach worklist island. Concentrates every interaction at one leaf:
 *  1. Owed outreach — deterministic signals; one click delegates a draft.
 *  2. Pending review — agent-drafted emails the founder edits/approves in place.
 *  3. Drafts & sent — the saved library per investor, with Copy + Mark sent.
 * Reuses SectionCard, AgentProposalBanner + useProposalAction, and InvestorSheet
 * verbatim. Mutations refresh via router.refresh.
 */
export function OutreachClient({
  signals,
  proposals,
  savedGroups,
  raise,
}: {
  signals: OutreachSignal[];
  proposals: OutreachDraftProposal[];
  savedGroups: SavedDraftGroup[];
  raise: OutreachRaise;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();

  const [investorSheetId, setInvestorSheetId] = useState<number | null>(null);
  // Per-session dismissals + optimistic removals of owed-outreach rows.
  const [hiddenSignals, setHiddenSignals] = useState<Set<string>>(new Set());

  const visibleSignals = useMemo(
    () => signals.filter((s) => !hiddenSignals.has(s.key)),
    [signals, hiddenSignals],
  );

  const hideSignal = (key: string) =>
    setHiddenSignals((prev) => new Set(prev).add(key));

  const owedCount = visibleSignals.length;
  const reviewCount = proposals.length;
  const showTerminal = owedCount === 0 && reviewCount === 0 && savedGroups.length === 0;

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-3"
    >
      <motion.div variants={riseVariants}>
        <Header owedCount={owedCount} raise={raise} />
      </motion.div>

      {showTerminal && (
        <motion.div variants={riseVariants}>
          <OutreachEmpty raise={raise} />
        </motion.div>
      )}

      {owedCount > 0 && (
        <motion.div variants={riseVariants}>
          <SectionCard
            title="Owed outreach"
            description="Emails the data says you owe — one click drafts each with your agent."
            defaultOpen
            contentClassName="p-0"
          >
            <div className="divide-y">
              <AnimatePresence initial={false}>
                {visibleSignals.map((s) => (
                  <OwedRow
                    key={s.key}
                    signal={s}
                    onDrafted={() => {
                      hideSignal(s.key);
                      refresh();
                    }}
                    onDismiss={() => hideSignal(s.key)}
                    onOpenInvestor={setInvestorSheetId}
                  />
                ))}
              </AnimatePresence>
            </div>
          </SectionCard>
        </motion.div>
      )}

      {reviewCount > 0 && (
        <motion.div variants={riseVariants}>
          <SectionCard
            title="Pending review"
            description="Agent-drafted emails — edit or regenerate, then approve to save or dismiss to discard."
            defaultOpen
            summary={
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-primary">
                {reviewCount}
              </span>
            }
            contentClassName="flex flex-col gap-3 p-4"
          >
            <AnimatePresence initial={false}>
              {proposals.map((p) => (
                <ReviewCard
                  key={p.id}
                  proposal={p}
                  onResolved={refresh}
                  onOpenInvestor={setInvestorSheetId}
                />
              ))}
            </AnimatePresence>
          </SectionCard>
        </motion.div>
      )}

      {savedGroups.length > 0 && (
        <motion.div variants={riseVariants}>
          <SectionCard
            title="Drafts & sent"
            description="Your saved outreach, by investor."
            contentClassName="p-0"
          >
            <div className="divide-y">
              {savedGroups.map((g) => (
                <DraftLibraryGroup
                  key={g.investorId}
                  group={g}
                  onSent={refresh}
                  onOpenInvestor={setInvestorSheetId}
                />
              ))}
            </div>
          </SectionCard>
        </motion.div>
      )}

      <InvestorSheet
        key={investorSheetId ?? "sheet-none"}
        investorId={investorSheetId}
        onOpenChange={(o) => !o && setInvestorSheetId(null)}
      />
    </motion.div>
  );
}

/** Title + raise scent line, copied from the Tasks board Header idiom. */
function Header({ owedCount, raise }: { owedCount: number; raise: OutreachRaise }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <h2 className="font-heading text-[15px] font-normal text-foreground">
          {owedCount} owed {owedCount === 1 ? "email" : "emails"}
        </h2>
      </div>
      {raise.roundName != null && raise.gap > 0 && (
        <p className="text-xs">
          <span className="font-medium tabular-nums text-foreground">{usdCompact(raise.gap)}</span>
          <span className="text-muted-foreground">
            {" "}
            from closing your {raise.roundName} · {raise.inConversation}{" "}
            {raise.inConversation === 1 ? "investor" : "investors"} in conversation
          </span>
        </p>
      )}
    </div>
  );
}
