import type { TaskBucket } from "@/lib/crm/dates";

/** The meeting a task came from, surfaced in the detail sheet. */
export type TaskMeetingRef = {
  id: number;
  label: string; // e.g. "Jun 12 partner call · granola"
};

/** A task as rendered on the Tasks board — server-shaped, client-safe. */
export type TaskTicket = {
  id: number;
  text: string;
  notes: string | null;
  bucket: TaskBucket;
  dueAt: string | null; // raw ISO/date for the reschedule control
  dueLabel: string | null;
  status: string; // open | done | canceled
  pinned: boolean;
  investorId: number | null;
  investorName: string | null;
  logoSrc: string | null;
  // Relational context derived from the linked investor.
  stageLabel: string | null; // the investor's current pipeline status
  stageStyle: string | null; // STATUS_STYLES class for the stage chip
  impactLabel: string | null; // "$2M · Term sheet" — raise context
  impactScore: number; // within-lane ordering (raise impact)
  meeting: TaskMeetingRef | null;
  createdAt: string | null;
};
