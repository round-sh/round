import { usd } from "../../format";
import type { ProposalChange } from "./types";

/**
 * Pure formatting helpers for a proposal's before→after diff. No db / fs, so
 * handlers can build their `changes` view from these without pulling in the
 * data layer. `fieldLabel` / `fieldValue` are money-aware and null-safe.
 */

/** Human label for a touched field key (sentence-case). */
export function fieldLabel(key: string): string {
  const map: Record<string, string> = {
    status: "Status",
    nextAction: "Next action",
    nextActionDueAt: "Next action due",
    tier: "Tier",
    fit: "Fit",
    checkSize: "Check size",
    committedAmount: "Committed",
    whyFit: "Why fit",
    talkingPoints: "Talking points",
    text: "Title",
    dueAt: "Due",
    notes: "Notes",
    investorId: "Investor",
    email: "Email",
    role: "Role",
    linkedin: "LinkedIn",
    xHandle: "X",
    phone: "Phone",
    primary: "Primary",
    targetAmount: "Target raise",
    postMoneyVal: "Post-money",
    name: "Name",
    label: "Label",
    category: "Category",
    salaryEach: "Salary each",
    count: "Headcount",
    monthlyAmount: "Monthly",
    startMonth: "Start month",
  };
  return map[key] ?? key;
}

/** Money-shaped field keys render as USD in the diff. */
const MONEY_FIELDS = new Set([
  "checkSize",
  "committedAmount",
  "targetAmount",
  "postMoneyVal",
  "salaryEach",
  "monthlyAmount",
]);

/** Render one field value for the before→after diff (money-aware, null-safe). */
export function fieldValue(key: string, value: unknown): string {
  if (value == null || value === "") return "(empty)";
  if (MONEY_FIELDS.has(key) && typeof value === "number") return usd(value);
  return String(value);
}

/**
 * Diff a row patch against the live row's current values — the before is real.
 * Used by the *.update kinds (investors / tasks / contacts).
 */
export function diffPatch(
  patch: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
): ProposalChange[] {
  return Object.entries(patch).map(([key, after]) => ({
    field: fieldLabel(key),
    before: fieldValue(key, current?.[key]),
    after: fieldValue(key, after),
  }));
}

/**
 * Render a "new thing" object as before:"—" rows (add kinds — contacts/spend),
 * skipping the keys in `omit` and any null/empty values.
 */
export function newRows(
  obj: Record<string, unknown>,
  omit: string[] = [],
): ProposalChange[] {
  const skip = new Set(omit);
  return Object.entries(obj)
    .filter(([key]) => !skip.has(key) && obj[key] != null && obj[key] !== "")
    .map(([key, after]) => ({ field: fieldLabel(key), before: "—", after: fieldValue(key, after) }));
}
