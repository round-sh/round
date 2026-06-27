/**
 * Investor pipeline statuses that count as "engaged" — anything past cold,
 * short of Passed/On hold. Shared by the overview page and round setup so the
 * traction math reads the funnel the same way everywhere.
 */
export const ENGAGED_STATUSES = new Set([
  "Warm path building",
  "Outreach sent",
  "Replied",
  "Meeting set",
  "Met",
  "Diligence",
  "Term sheet",
  "Committed",
]);

export const COMMITTED_STATUS = "Committed";
