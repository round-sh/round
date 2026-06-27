/**
 * Natural-language quick-add parsing for tasks. Lets the founder type
 * "follow up with Sequoia friday" and get a task linked to Sequoia, due Friday —
 * no form fields. Pulls a due date and an investor out of free text, strips the
 * date phrase, and leaves the rest as the task title.
 *
 * Client-safe: no node imports. Deliberately conservative — when a token is
 * ambiguous it's left in the title rather than guessed wrong.
 */

import { dueLabel, localIso } from "@/lib/crm/dates";

export type ParsedTaskInput = {
  text: string;
  dueAt: string | null;
  dueLabel: string | null;
  investorId: number | null;
  investorName: string | null;
};

export type InvestorLite = { id: number; name: string };

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
  dec: 11, december: 11,
};

function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
}

/** Days until the next given weekday; 0 = today. `forceNext` skips to next week. */
function untilWeekday(base: Date, target: number, forceNext: boolean): number {
  let delta = (target - base.getDay() + 7) % 7;
  if (forceNext) delta = delta === 0 ? 7 : delta + 7;
  return delta;
}

/** Find a date phrase in `text`; return the resolved date + the phrase to strip. */
function detectDate(text: string, now: Date): { dueAt: string; phrase: string } | null {
  // Ordered [pattern, resolver]; first match wins.
  const matchers: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/\b(today|tonight)\b/i, () => localIso(addDays(now, 0))],
    [/\b(tomorrow|tmrw|tmr)\b/i, () => localIso(addDays(now, 1))],
    [/\bthis weekend\b/i, () => localIso(addDays(now, untilWeekday(now, 6, false)))],
    [/\bnext week\b/i, () => localIso(addDays(now, 7))],
    [/\bin (\d+) days?\b/i, (m) => localIso(addDays(now, Number(m[1])))],
    [
      /\bnext (sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b/i,
      (m) => localIso(addDays(now, untilWeekday(now, WEEKDAYS[m[1].toLowerCase()], true))),
    ],
    [
      /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b/i,
      (m) => localIso(addDays(now, untilWeekday(now, WEEKDAYS[m[1].toLowerCase()], false))),
    ],
    [
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i,
      (m) => monthDay(MONTHS[m[1].toLowerCase()], Number(m[2]), now),
    ],
    [
      /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i,
      (m) => monthDay(MONTHS[m[2].toLowerCase()], Number(m[1]), now),
    ],
    [/\b(\d{1,2})\/(\d{1,2})\b/, (m) => monthDay(Number(m[1]) - 1, Number(m[2]), now)],
  ];

  for (const [re, resolve] of matchers) {
    const m = text.match(re);
    if (m) return { dueAt: resolve(m), phrase: m[0] };
  }
  return null;
}

/** Resolve a month/day to the next such date (rolls to next year if past). */
function monthDay(monthIndex: number, day: number, now: Date): string {
  if (Number.isNaN(monthIndex) || day < 1 || day > 31) return localIso(now);
  let year = now.getFullYear();
  let d = new Date(year, monthIndex, day);
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  if (d.getTime() < todayStart.getTime()) {
    year += 1;
    d = new Date(year, monthIndex, day);
  }
  return localIso(d);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parse raw quick-add text into a task draft (title + optional due + investor). */
export function parseTaskInput(
  raw: string,
  investors: InvestorLite[],
  now: Date = new Date(),
): ParsedTaskInput {
  let text = raw;

  // Date.
  let dueAt: string | null = null;
  const dateHit = detectDate(text, now);
  if (dateHit) {
    dueAt = dateHit.dueAt;
    // Strip the phrase plus a dangling "by/on/due" preposition before it.
    const idx = text.toLowerCase().indexOf(dateHit.phrase.toLowerCase());
    if (idx >= 0) {
      const before = text.slice(0, idx).replace(/\b(by|on|due|due on|due by)\s*$/i, "");
      text = `${before}${text.slice(idx + dateHit.phrase.length)}`;
    }
  }

  // Investor — explicit @mention wins, else a whole-word name match (longest).
  let investorId: number | null = null;
  let investorName: string | null = null;
  const atMatch = text.match(/@([\w .&'-]+)/);
  if (atMatch) {
    const q = atMatch[1].trim().toLowerCase();
    const hit =
      investors.find((i) => i.name.toLowerCase() === q) ??
      investors.find((i) => i.name.toLowerCase().startsWith(q)) ??
      investors.find((i) => i.name.toLowerCase().includes(q));
    if (hit) {
      investorId = hit.id;
      investorName = hit.name;
      text = text.replace(atMatch[0], hit.name); // keep it reading naturally
    }
  } else {
    const byLength = [...investors].sort((a, b) => b.name.length - a.name.length);
    for (const inv of byLength) {
      if (new RegExp(`\\b${escapeRegExp(inv.name)}\\b`, "i").test(text)) {
        investorId = inv.id;
        investorName = inv.name;
        break;
      }
    }
  }

  const cleaned = text.replace(/\s{2,}/g, " ").trim() || raw.trim();
  return { text: cleaned, dueAt, dueLabel: dueLabel(dueAt, now), investorId, investorName };
}
