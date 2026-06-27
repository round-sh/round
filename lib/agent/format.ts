/**
 * Shared, render-agnostic formatters for the agent surfaces — the before→after
 * field-diff idiom is used in two places (the enrichment review dialog and the
 * approvals queue's FieldDiff), so the value renderer lives here once instead of
 * being copied. Pure strings in, pure strings out: safe on the server boundary.
 */

/** Hostname of a URL, www-stripped; falls back to the raw string. */
export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * A short, one-line preview of a field value for a diff row. Empty → "(empty)";
 * multi-line collapses to a line count + first-line teaser; long single lines
 * are truncated. The single renderer behind both enrichment review and the
 * approvals FieldDiff so the two surfaces stay visually identical.
 */
export function preview(value: string | number | null | undefined): string {
  if (value == null || value === "") return "(empty)";
  const s = String(value);
  const lines = s.split("\n").filter((l) => l.trim());
  if (lines.length > 1) return `${lines.length} lines — “${lines[0].slice(0, 60)}…”`;
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
}
