/**
 * Hunk math shared by the file-edit review flow. The browser renders a Monaco
 * diff of `baseContent` → `proposedContent` and lets the founder accept/reject
 * individual hunks; the server re-derives the final file from the SAME inputs
 * plus the accepted-hunk index set, so the merge is deterministic and the server
 * (not the renderer) is the source of truth for what lands on disk.
 *
 * `diff` (jsdiff) numbers hunks 1-based and emits each line prefixed with one of
 * " " (context), "+" (added), "-" (removed), or "\" (no-newline marker).
 */
import { structuredPatch } from "diff";

export type Hunk = {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
};

/** Split base→proposed into ordered, non-overlapping hunks (3 lines context). */
export function computeHunks(base: string, proposed: string): Hunk[] {
  const patch = structuredPatch("a", "b", base, proposed, "", "", { context: 3 });
  return patch.hunks.map((h) => ({
    oldStart: h.oldStart,
    oldLines: h.oldLines,
    newStart: h.newStart,
    newLines: h.newLines,
    lines: h.lines,
  }));
}

/**
 * Rebuild the file from `base`, applying only the hunks whose index is accepted.
 * Untouched regions are copied verbatim; an accepted hunk emits its new side
 * (context + additions), a rejected hunk emits its original side (context +
 * deletions). Hunks are ordered by `oldStart` and non-overlapping, so a single
 * left-to-right pass is correct.
 *
 * Invariants (asserted in the spike): accept-all === proposed, reject-all === base.
 */
export function mergeAcceptedHunks(
  base: string,
  hunks: Hunk[],
  accepted: boolean[],
): string {
  // Preserve the document's trailing-newline shape: split on \n but remember
  // whether the last line was empty (i.e. the file ended with a newline).
  const baseLines = base.split("\n");
  const out: string[] = [];
  let cursor = 0; // 0-based index into baseLines; next un-copied original line

  hunks.forEach((h, i) => {
    const hunkStart = h.oldStart - 1; // jsdiff is 1-based
    while (cursor < hunkStart && cursor < baseLines.length) {
      out.push(baseLines[cursor++]);
    }
    for (const line of h.lines) {
      const tag = line[0];
      const text = line.slice(1);
      if (tag === "\\") continue; // "\ No newline at end of file" marker
      if (accepted[i]) {
        if (tag === "+" || tag === " ") out.push(text);
      } else {
        if (tag === "-" || tag === " ") out.push(text);
      }
    }
    cursor = hunkStart + h.oldLines; // advance past the original lines consumed
  });

  while (cursor < baseLines.length) out.push(baseLines[cursor++]);
  return out.join("\n");
}

/** A short `@@ -a,b +c,d @@` label for a hunk (review-rail header). */
export function hunkHeader(h: Hunk): string {
  return `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`;
}
