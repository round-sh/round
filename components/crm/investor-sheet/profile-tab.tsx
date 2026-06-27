"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarPlus, ListPlus, PenLine } from "lucide-react";

import {
  addInvestorTask,
  approveProposalFromBoard,
  createAgentAskProposal,
  logInvestorMeeting,
  rejectProposalFromBoard,
  updateInvestorProfileField,
  updateNextAction,
  type EditableProfileField,
} from "@/app/(app)/crm/pipeline/actions";
import { AgentProposalBanner } from "@/components/round/agent-proposal-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { agentAskForStatus } from "@/lib/crm/stages";
import { riseVariants, staggerContainer } from "@/lib/motion";

import { AccentPulse, FieldLabel, InlineEdit, SuccessToast } from "./_field";
import { PeopleSection } from "./people-section";
import type { InvestorDetail } from "./investor-sheet";

type PendingProposal = InvestorDetail["pendingProposals"][number];

function Field({
  label,
  value,
  className,
}: {
  label: string;
  value: string | number | null | undefined;
  className?: string;
}) {
  if (value == null || value === "") return null;
  return (
    <div className={`flex flex-col gap-0.5 ${className ?? ""}`}>
      <FieldLabel>{label}</FieldLabel>
      <p className="whitespace-pre-wrap text-sm text-foreground">{value}</p>
    </div>
  );
}

/**
 * Click-to-edit fund-card fact built on the shared InlineEdit primitive — it
 * renders even when empty so a manually-added investor (e.g. an angel with no
 * enrichment run) can have its check size etc. filled in by hand, and every
 * commit replays the same accent-pulse success cue.
 */
function EditableField({
  label,
  value,
  placeholder,
  onSave,
  className,
}: {
  label: string;
  value: string | null | undefined;
  placeholder?: string;
  onSave: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-0.5 ${className ?? ""}`}>
      <FieldLabel>{label}</FieldLabel>
      <InlineEdit
        value={value}
        placeholder={placeholder ?? "Add…"}
        onSave={onSave}
        aria-label={label}
      />
    </div>
  );
}

/**
 * The agent's pending move on this investor, rendered with the shared banner
 * plus a legible old→new diff line so the founder approves with confidence —
 * not blind. Falls back to summary-only when the payload carries no structured
 * field changes (e.g. a free-form draft proposal).
 */
function ProposalRow({
  proposal,
  refresh,
}: {
  proposal: PendingProposal;
  refresh: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const diff = proposal.changes[0] ?? null;

  return (
    <div className="flex flex-col gap-1">
      <AgentProposalBanner
        summary={proposal.summary}
        pending={pending}
        onApprove={() =>
          startTransition(async () => {
            await approveProposalFromBoard(proposal.id);
            refresh();
          })
        }
        onReject={() =>
          startTransition(async () => {
            await rejectProposalFromBoard(proposal.id);
            refresh();
          })
        }
      />
      {diff && (
        <p className="flex flex-wrap items-baseline gap-1.5 px-3 text-xs">
          <span className="font-medium text-muted-foreground">{diff.field}</span>
          <span className="text-muted-foreground line-through">{diff.before}</span>
          <span className="text-muted-foreground">→</span>
          <span className="text-foreground">{diff.after}</span>
        </p>
      )}
    </div>
  );
}

/**
 * Who this investor is — the structured fund card — plus everything the
 * founder acts on right after a call: pending agent proposals, the editable
 * next action, and fast meeting/task capture. The whole body cascades in on
 * tab switch (staggerContainer/riseVariants), and every save lands a success
 * cue rather than a flat green line.
 */
export function ProfileTab({ detail, refresh }: { detail: InvestorDetail; refresh: () => void }) {
  const inv = detail.investor;
  const [pending, startTransition] = useTransition();
  const [taskText, setTaskText] = useState("");
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [nextActionDraft, setNextActionDraft] = useState<string | null>(null);
  const [nextActionPulse, setNextActionPulse] = useState(0);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const agentAsk = agentAskForStatus(inv.status);
  const proposals = detail.pendingProposals;

  function saveProfileField(field: EditableProfileField, value: string) {
    startTransition(async () => {
      await updateInvestorProfileField(inv.id, field, value);
      setConfirmation("Saved.");
      refresh();
    });
  }

  function saveNextAction() {
    if (nextActionDraft == null) return;
    const text = nextActionDraft;
    setNextActionDraft(null);
    if (text.trim() === (inv.nextAction ?? "").trim()) return;
    setNextActionPulse((k) => k + 1);
    startTransition(async () => {
      await updateNextAction(inv.id, text);
      setConfirmation("Next action saved.");
      refresh();
    });
  }

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-4"
    >
      {/* The agent's pending moves on this investor — one shared banner each,
          with an old→new diff so the founder approves with eyes open. */}
      {proposals.length > 0 && (
        <motion.div variants={riseVariants} className="flex flex-col gap-2">
          <AnimatePresence initial={false}>
            {proposals.map((p) => (
              <ProposalRow key={p.id} proposal={p} refresh={refresh} />
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Next action — editable in place; this is "what do I do today". */}
      <motion.div variants={riseVariants} className="flex flex-col gap-1">
        <FieldLabel>Next action</FieldLabel>
        {nextActionDraft == null ? (
          <AccentPulse pulseKey={nextActionPulse}>
            <button
              type="button"
              onClick={() => setNextActionDraft(inv.nextAction ?? "")}
              className="w-full rounded-md border border-dashed px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:border-foreground/30"
            >
              {inv.nextAction || <span className="text-muted-foreground">Set the next move…</span>}
            </button>
          </AccentPulse>
        ) : (
          <Input
            autoFocus
            value={nextActionDraft}
            onChange={(e) => setNextActionDraft(e.target.value)}
            onBlur={saveNextAction}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveNextAction();
              if (e.key === "Escape") {
                e.stopPropagation();
                setNextActionDraft(null);
              }
            }}
            className="h-8 text-sm"
          />
        )}
      </motion.div>

      {/* Quick capture — meetings and tasks in seconds, post-call. */}
      <motion.div
        variants={riseVariants}
        className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3"
      >
        <div className="flex items-center gap-2">
          <Input
            placeholder="Log a meeting (title)"
            value={meetingTitle}
            onChange={(e) => setMeetingTitle(e.target.value)}
            className="h-8 text-sm"
          />
          <Input
            type="date"
            value={meetingDate}
            onChange={(e) => setMeetingDate(e.target.value)}
            className="h-8 w-36 shrink-0 text-sm"
            aria-label="Meeting date"
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8 shrink-0"
            disabled={pending || !meetingTitle.trim()}
            onClick={() =>
              startTransition(async () => {
                await logInvestorMeeting(inv.id, {
                  title: meetingTitle.trim(),
                  date: meetingDate || undefined,
                });
                setMeetingTitle("");
                setMeetingDate("");
                setConfirmation("Meeting logged.");
                refresh();
              })
            }
          >
            <CalendarPlus className="size-3.5" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Input
            placeholder="Add a follow-up task"
            value={taskText}
            onChange={(e) => setTaskText(e.target.value)}
            className="h-8 text-sm"
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8 shrink-0"
            disabled={pending || !taskText.trim()}
            onClick={() =>
              startTransition(async () => {
                await addInvestorTask(inv.id, taskText.trim());
                setTaskText("");
                setConfirmation("Task added.");
                refresh();
              })
            }
          >
            <ListPlus className="size-3.5" />
          </Button>
        </div>
        {agentAsk && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 justify-start gap-1.5"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await createAgentAskProposal(inv.id, agentAsk.ask);
                setConfirmation("Queued for the agent — review in Approvals.");
                refresh();
              })
            }
          >
            <PenLine className="size-3.5" /> {agentAsk.label}
          </Button>
        )}
        <SuccessToast message={confirmation} onDismiss={() => setConfirmation(null)} />
      </motion.div>

      {/* The fund card — an executive lede on who they are, then the facts. */}
      <motion.div variants={riseVariants} className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="About" value={inv.about} className="col-span-2" />
        <Field label="Type" value={inv.type} />
        <EditableField label="HQ" value={inv.hq} onSave={(v) => saveProfileField("hq", v)} />
        <EditableField
          label="Stage focus"
          value={inv.stage}
          onSave={(v) => saveProfileField("stage", v)}
        />
        <EditableField
          label="Check size"
          value={inv.checkSize}
          placeholder="$25k–$100k"
          onSave={(v) => saveProfileField("checkSize", v)}
        />
        <EditableField
          label="Leads round"
          value={inv.leadsRound}
          onSave={(v) => saveProfileField("leadsRound", v)}
        />
        <EditableField
          label="Fund vintage"
          value={inv.fundVintage}
          onSave={(v) => saveProfileField("fundVintage", v)}
        />
        <EditableField
          label="Warm path"
          value={inv.warmPath}
          onSave={(v) => saveProfileField("warmPath", v)}
        />
        <PeopleSection investorId={inv.id} contacts={detail.contacts} refresh={refresh} />
        {inv.fit != null ? (
          <div className="col-span-2 flex flex-col gap-0.5">
            <FieldLabel>Why fit</FieldLabel>
            <div className="flex items-center gap-2">
              <span className="tabular-nums text-sm text-foreground">{inv.fit}/10</span>
              <span className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary/70"
                  style={{ width: `${Math.min(10, Math.max(0, inv.fit)) * 10}%` }}
                />
              </span>
            </div>
            {inv.whyFit && (
              <p className="whitespace-pre-wrap text-sm text-foreground">{inv.whyFit}</p>
            )}
          </div>
        ) : (
          <Field label="Why fit" value={inv.whyFit} className="col-span-2" />
        )}
        <Field label="Notable bets" value={inv.notableBets} className="col-span-2" />
      </motion.div>

      <motion.div variants={riseVariants}>
        <Field label="Notes" value={inv.notes} />
      </motion.div>
    </motion.div>
  );
}
