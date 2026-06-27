"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Check, RefreshCw, Sparkles } from "lucide-react";

import {
  approveOutreachDraft,
  dismissOutreachDraft,
} from "@/app/(app)/crm/outreach/actions";
import { InvestorAvatarClient } from "@/components/investors/avatar-core";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { useProposalAction } from "@/components/round/use-proposal-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ContextPanel } from "./context-panel";
import { kindLabel, kindObjectives, REGEN_PRESETS } from "./outreach-shared";
import type { OutreachDraftProposal } from "./types";
import { useReviewDraft } from "./use-review-draft";

/**
 * An agent-drafted email under review — a real draft workspace: edit subject and
 * body in place, regenerate with a steer (presets or free-text), see what the
 * agent used (signals / meetings / docs + freshness + gaps) and the objectives
 * it wrote to. Approve writes the on-screen draft; dismiss discards. Edits and
 * regenerations rewrite the still-pending proposal, so the loop is untouched.
 */
export function ReviewCard({
  proposal,
  onResolved,
  onOpenInvestor,
}: {
  proposal: OutreachDraftProposal;
  onResolved: () => void;
  onOpenInvestor: (id: number) => void;
}) {
  // Approve / dismiss live on their own proposal-action strip.
  const { pending, error, run } = useProposalAction();

  // Editable buffer + save/regenerate state machine.
  const {
    subject,
    setSubject,
    body,
    setBody,
    instruction,
    setInstruction,
    dirty,
    working,
    error: draftError,
    revert,
    save,
    regenerate,
  } = useReviewDraft({
    id: proposal.id,
    serverSubject: proposal.subject,
    serverBody: proposal.body,
    onResolved,
  });

  const [showContext, setShowContext] = useState(false);

  const busy = pending || working;

  const suffix = [proposal.investorName, proposal.impactLabel].filter(Boolean).join(" · ");
  const bannerSummary = suffix ? `${proposal.summary} · ${suffix}` : proposal.summary;
  const objectives = kindObjectives(proposal.kind);
  const ctx = proposal.context;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      className="flex flex-col gap-2"
    >
      <AgentProposalBanner
        summary={bannerSummary}
        pending={pending}
        onApprove={() =>
          run(() =>
            approveOutreachDraft(proposal.id).then((r) => {
              if (r.ok) onResolved();
              return r;
            }),
          )
        }
        onReject={() =>
          run(() =>
            dismissOutreachDraft(proposal.id).then((r) => {
              if (r.ok) onResolved();
              return r;
            }),
          )
        }
      />
      <div className="flex flex-col gap-2.5 rounded-lg border bg-card/60 px-3 py-2.5 text-sm">
        {/* Kind + investor + the objectives this draft is aiming for. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {kindLabel(proposal.kind)}
          </span>
          {proposal.investorName && (
            <button
              type="button"
              onClick={() => proposal.investorId != null && onOpenInvestor(proposal.investorId)}
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <InvestorAvatarClient
                name={proposal.investorName}
                logoSrc={proposal.logoSrc}
                className="h-3.5 w-3.5 rounded-[3px] text-[8px]"
              />
              {proposal.investorName}
            </button>
          )}
          <span className="ml-auto truncate text-[11px] text-muted-foreground/80">
            Aiming for: {objectives.join(" · ")}
          </span>
        </div>

        {/* Editable subject + body. */}
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject line"
          disabled={busy}
          className="h-8 w-full rounded-md border bg-background px-2 text-sm font-medium text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="The agent will write the email here…"
          rows={Math.min(14, Math.max(5, body.split("\n").length + 1))}
          disabled={busy}
          className="w-full resize-y rounded-md border bg-background px-2 py-1.5 text-sm leading-relaxed text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
        />

        {/* Save / revert appear only when the founder has edited the draft. */}
        {dirty && (
          <div className="flex items-center gap-2">
            <Button size="sm" className="h-7 gap-1.5 px-2.5 text-xs" disabled={busy} onClick={save}>
              <Check className="size-3" /> Save edits
            </Button>
            <button
              type="button"
              disabled={busy}
              onClick={revert}
              className="text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-60"
            >
              Revert
            </button>
            <span className="text-[11px] text-amber-600 dark:text-amber-400">Unsaved edits</span>
          </div>
        )}

        {/* Regenerate — quick presets + a free-text steer. */}
        <div className="flex flex-col gap-1.5 border-t pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Sparkles className={cn("size-3 text-primary", working && "animate-pulse")} />
              {working ? "Regenerating…" : "Regenerate"}
            </span>
            {REGEN_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={busy}
                onClick={() => regenerate(p.instruction)}
                className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !busy) regenerate(instruction.trim() || undefined);
              }}
              placeholder="Tell the agent how to change it — e.g. lead with the pilot…"
              disabled={busy}
              className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
              disabled={busy}
              onClick={() => regenerate(instruction.trim() || undefined)}
            >
              <RefreshCw className={cn("size-3", working && "animate-spin")} /> Regenerate
            </Button>
          </div>
          {proposal.lastInstruction && (
            <p className="text-[11px] text-muted-foreground/70">Last steer: “{proposal.lastInstruction}”</p>
          )}
        </div>

        {/* What the agent used — inputs, freshness, gaps. */}
        {ctx && (
          <ContextPanel
            ctx={ctx}
            open={showContext}
            onToggle={() => setShowContext((o) => !o)}
            onOpenInvestor={() => proposal.investorId != null && onOpenInvestor(proposal.investorId)}
          />
        )}
      </div>
      {(draftError || error) && (
        <p className="px-1 text-[11px] text-rose-600 dark:text-rose-400">
          {draftError ?? `Couldn't apply — ${error}`}
        </p>
      )}
    </motion.div>
  );
}
