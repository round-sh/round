import type { OutreachContextManifest } from "@/lib/crm/outreach-context";

/** Human label for an outreach kind tag. */
export function kindLabel(kind: string | null): string {
  switch (kind) {
    case "intro-request":
      return "Intro request";
    case "forwardable-blurb":
      return "Forwardable blurb";
    case "cold-email":
      return "Cold email";
    case "follow-up":
      return "Follow-up";
    case "investor-update":
      return "Investor update";
    default:
      return "Outreach";
  }
}

/**
 * What this draft is trying to hit, by kind — mirrors the `kindBrief` the model
 * is given (lib/ai/outreach-email.ts), surfaced so the founder reviews against
 * the same objectives the agent wrote to.
 */
export function kindObjectives(kind: string | null): string[] {
  switch (kind) {
    case "follow-up":
      return ["Recall the last conversation", "Lead with what's new", "One clear next step"];
    case "intro-request":
    case "cold-email":
      return ["Lead with why this investor", "One sharp traction point", "One low-friction ask"];
    default:
      return ["Specific to this investor", "One clear ask"];
  }
}

/** Quick regenerate steers — each re-runs generation with this instruction. */
export const REGEN_PRESETS: { label: string; instruction: string }[] = [
  { label: "Shorter", instruction: "Make it noticeably shorter and tighter — cut any line that isn't pulling weight." },
  { label: "Warmer", instruction: "Make the tone a little warmer and more personal, without losing directness." },
  { label: "More direct", instruction: "Make it more direct and confident — get to the ask faster." },
  { label: "Sharper hook", instruction: "Open with a sharper, more specific hook tied to this investor." },
];

/** Short relative-ish date for manifest chips ("Jun 14"), null-safe. */
export function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** A single chip in the "what the agent used" manifest panel. */
export type ContextChip = { label: string; tone?: "stale" };

/**
 * Pure derivation of the manifest chips from a context manifest — input counts,
 * freshness, gaps — surfaced exactly as the ContextPanel renders them. Extracted
 * so the grouping/ordering logic is unit-testable apart from the DOM.
 */
export function buildContextChips(ctx: OutreachContextManifest): ContextChip[] {
  const signalDate = shortDate(ctx.signals.latest);
  const meetingDate = shortDate(ctx.meetings.latest);

  return [
    ...(ctx.recipient ? [{ label: `To: ${ctx.recipient.name}` }] : []),
    {
      label:
        ctx.signals.count > 0
          ? `${ctx.signals.count} signal${ctx.signals.count === 1 ? "" : "s"}${signalDate ? ` · ${signalDate}` : ""}`
          : "No signals",
      tone: ctx.signals.stale ? "stale" : undefined,
    },
    {
      label:
        ctx.meetings.count > 0
          ? `${ctx.meetings.count} meeting${ctx.meetings.count === 1 ? "" : "s"}${meetingDate ? ` · ${meetingDate}` : ""}`
          : "No meetings",
    },
    ...(ctx.objections.count > 0
      ? [{ label: `${ctx.objections.count} objection${ctx.objections.count === 1 ? "" : "s"}` }]
      : []),
    {
      label: ctx.companyDocs.present
        ? `${ctx.companyDocs.files.length} company doc${ctx.companyDocs.files.length === 1 ? "" : "s"}`
        : "No company docs",
    },
    ...(ctx.round.name ? [{ label: ctx.round.name }] : []),
  ];
}
