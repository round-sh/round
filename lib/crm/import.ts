import { normalizeHandle } from "../integrations/match";

/**
 * Parse pasted/CSV investor lists into investor rows for the import flow. Two
 * shapes are accepted:
 *   - CSV with a header row containing a `name` column (other columns mapped by
 *     alias below; unknown columns ignored).
 *   - A bare list with one investor name per line (no header / no commas).
 *
 * Pure and dependency-free so it can be unit-tested and shared by the CLI
 * (`round investors import`) and the in-app paste box.
 */

export type ParsedInvestor = {
  name: string;
  type?: string;
  hq?: string;
  stage?: string;
  checkSize?: string;
  website?: string;
  link?: string;
  contact?: string;
  linkedin?: string;
  xHandle?: string;
  tier?: string;
  fit?: number;
  notes?: string;
};

export type ImportParseResult = {
  rows: ParsedInvestor[];
  /** Human-readable problems (e.g. a row missing a name), 1-based by input line. */
  errors: string[];
};

/** Header alias → canonical field. */
const HEADER_MAP: Record<string, keyof ParsedInvestor> = {
  name: "name",
  fund: "name",
  firm: "name",
  investor: "name",
  type: "type",
  hq: "hq",
  location: "hq",
  stage: "stage",
  checksize: "checkSize",
  "check size": "checkSize",
  check: "checkSize",
  website: "website",
  site: "website",
  url: "website",
  link: "link",
  contact: "contact",
  partner: "contact",
  linkedin: "linkedin",
  x: "xHandle",
  twitter: "xHandle",
  handle: "xHandle",
  xhandle: "xHandle",
  tier: "tier",
  fit: "fit",
  notes: "notes",
};

/** Parse a single CSV line into cells, honoring double-quoted fields. */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function assign(row: ParsedInvestor, field: keyof ParsedInvestor, value: string): void {
  if (!value) return;
  if (field === "fit") {
    const n = Number(value);
    if (Number.isFinite(n)) row.fit = n;
  } else if (field === "xHandle") {
    const h = normalizeHandle(value);
    if (h) row.xHandle = h;
  } else {
    (row as Record<string, unknown>)[field] = value;
  }
}

export function parseInvestorsImport(text: string): ImportParseResult {
  const lines = text.split(/\r?\n/);
  const rows: ParsedInvestor[] = [];
  const errors: string[] = [];

  const firstNonEmpty = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmpty === -1) return { rows, errors };

  const headerCells = parseCsvLine(lines[firstNonEmpty]).map((c) => c.toLowerCase());
  // Only treat the first line as a header when it has multiple columns — a
  // single-column input is a bare name list, even if that first name happens to
  // be a header word (e.g. a fund literally named "Fund").
  const hasHeader = headerCells.length > 1 && headerCells.some((c) => HEADER_MAP[c] === "name");

  if (!hasHeader) {
    // Bare list: one name per non-empty line.
    for (const line of lines) {
      const name = line.trim();
      if (name) rows.push({ name });
    }
    return { rows, errors };
  }

  const cols = headerCells.map((c) => HEADER_MAP[c] ?? null);
  for (let i = firstNonEmpty + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cells = parseCsvLine(lines[i]);
    const row: ParsedInvestor = { name: "" };
    cells.forEach((cell, idx) => {
      const field = cols[idx];
      if (field) assign(row, field, cell);
    });
    if (!row.name) {
      errors.push(`Line ${i + 1}: skipped (no name).`);
      continue;
    }
    rows.push(row);
  }

  return { rows, errors };
}
