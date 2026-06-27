/**
 * Shared date helpers for the CRM. The DB stores timestamps in mixed shapes
 * (ISO `2026-06-15T..Z`, sqlite `2026-06-15 12:00:00`, or date-only
 * `2026-06-15`), so every reader needs the same tolerant parse.
 */

/** Tolerant parse for the mixed timestamp shapes in the DB (ISO / sqlite / date-only). */
export function parseDbDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Date-only (a due date) is a calendar day in the founder's timezone, so
  // build it as LOCAL midnight — `new Date("2026-06-15")` would be UTC midnight,
  // which reads as the previous day west of UTC and mis-buckets "today" as overdue.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // Full timestamps: ISO as-is; sqlite "YYYY-MM-DD HH:MM:SS" is UTC.
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Local YYYY-MM-DD for a Date — date-only fields (due dates) read in the
 *  founder's timezone, not UTC. The shared formatter for the whole CRM. */
export function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Urgency lane for a task, by its due date relative to `now`. */
export type TaskBucket = "overdue" | "today" | "week" | "later" | "none";

/**
 * Bucket a due date into a Linear-style urgency lane. "today" is the remainder
 * of the local calendar day; "week" is the next 7 days after that.
 */
export function taskBucket(dueAt: string | null | undefined, now: Date): TaskBucket {
  const due = parseDbDate(dueAt);
  if (!due) return "none";
  if (due.getTime() < startOfDay(now).getTime()) return "overdue";
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  if (due.getTime() <= endOfToday.getTime()) return "today";
  const weekEnd = new Date(endOfToday);
  weekEnd.setDate(weekEnd.getDate() + 7);
  if (due.getTime() <= weekEnd.getTime()) return "week";
  return "later";
}

function startOfDay(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

/**
 * Relative day phrasing for a stored timestamp, mirroring the "12d ago" idiom in
 * lib/crm/signals.ts: "today" for the current local day, else "Nd ago". Returns
 * null when the value is empty/unparseable (caller hides the line). Future-dated
 * values clamp to "today" — a sync timestamp shouldn't read as being in the future.
 */
export function relativeDay(iso: string | null, now: Date): string | null {
  const then = parseDbDate(iso);
  if (!then) return null;
  const days = Math.floor(
    (startOfDay(now).getTime() - startOfDay(then).getTime()) / 86_400_000,
  );
  if (days <= 0) return "today";
  return `${days}d ago`;
}

/**
 * Fine-grained relative phrasing for recent events (a feed sync, a fetch) where
 * day-granularity is too coarse: "just now", "Nm ago", "Nh ago", else "Nd ago".
 * Returns null when empty/unparseable (caller hides the line). Future-dated values
 * clamp to "just now".
 */
export function relativeTime(iso: string | null, now: Date): string | null {
  const then = parseDbDate(iso);
  if (!then) return null;
  const mins = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (mins <= 0) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Short, human due label: "Jun 15". Year shown only when not the current one. */
export function dueLabel(dueAt: string | null | undefined, now: Date): string | null {
  const due = parseDbDate(dueAt);
  if (!due) return null;
  const opts: Intl.DateTimeFormatOptions =
    due.getFullYear() === now.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" };
  return due.toLocaleDateString(undefined, opts);
}
