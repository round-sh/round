import { describe, expect, it } from "vitest";

import {
  compareRows,
  deriveStatusOptions,
  deriveStatusVocab,
  deriveTypeOptions,
  filterAndSortInvestors,
} from "./filter-investors";
import type { InvestorRow, SortState } from "./investors-table";
import { EMPTY_INVESTOR_FILTERS, type InvestorFilters } from "./investors-toolbar";

function row(overrides: Partial<InvestorRow> & { id: number; name: string }): InvestorRow {
  return {
    rank: null,
    tier: null,
    type: null,
    contact: null,
    people: [],
    website: null,
    link: null,
    linkedin: null,
    xHandle: null,
    checkSize: null,
    fundVintage: null,
    fit: null,
    about: null,
    whyFit: null,
    notes: null,
    status: "Not started",
    starred: false,
    lastContactAt: null,
    nextActionDueAt: null,
    nextAction: null,
    committedAmount: null,
    signalsFetchedAt: null,
    hasPendingProposal: false,
    logoSrc: null,
    ...overrides,
  };
}

const now = new Date("2026-06-23T12:00:00Z");
const filters = (over: Partial<InvestorFilters> = {}): InvestorFilters => ({
  ...EMPTY_INVESTOR_FILTERS,
  ...over,
});

describe("compareRows", () => {
  it("sorts by rank ascending, nulls last", () => {
    const a = row({ id: 1, name: "Alpha", rank: 2 });
    const b = row({ id: 2, name: "Beta", rank: 1 });
    const c = row({ id: 3, name: "Gamma", rank: null });
    const sort: SortState = { key: "rank", dir: "asc" };
    const sorted = [a, b, c].sort((x, y) => compareRows(x, y, sort));
    expect(sorted.map((r) => r.name)).toEqual(["Beta", "Alpha", "Gamma"]);
  });

  it("breaks ties by name when ranks are equal-null", () => {
    const a = row({ id: 1, name: "Zed", rank: null });
    const b = row({ id: 2, name: "Ace", rank: null });
    const sort: SortState = { key: "rank", dir: "asc" };
    expect([a, b].sort((x, y) => compareRows(x, y, sort)).map((r) => r.name)).toEqual([
      "Ace",
      "Zed",
    ]);
  });

  it("sorts fit descending and keeps nulls last regardless of dir", () => {
    const a = row({ id: 1, name: "A", fit: 4 });
    const b = row({ id: 2, name: "B", fit: 9 });
    const c = row({ id: 3, name: "C", fit: null });
    const sort: SortState = { key: "fit", dir: "desc" };
    expect([a, b, c].sort((x, y) => compareRows(x, y, sort)).map((r) => r.name)).toEqual([
      "B",
      "A",
      "C",
    ]);
  });

  it("sorts status by pipeline order, custom statuses last", () => {
    const a = row({ id: 1, name: "A", status: "Committed" });
    const b = row({ id: 2, name: "B", status: "Not started" });
    const c = row({ id: 3, name: "C", status: "Custom thing" });
    const sort: SortState = { key: "status", dir: "asc" };
    expect([a, b, c].sort((x, y) => compareRows(x, y, sort)).map((r) => r.name)).toEqual([
      "B",
      "A",
      "C",
    ]);
  });
});

describe("derive*Options", () => {
  const rows = [
    row({ id: 1, name: "A", type: "Fund", status: "Committed" }),
    row({ id: 2, name: "B", type: "Angel", status: "Not started" }),
    row({ id: 3, name: "C", type: null, status: "Mystery custom" }),
    row({ id: 4, name: "D", type: "Fund", status: "Committed" }),
  ];

  it("type options are distinct, non-null, sorted", () => {
    expect(deriveTypeOptions(rows)).toEqual(["Angel", "Fund"]);
  });

  it("status options put canonical first (pipeline order) then custom sorted", () => {
    expect(deriveStatusOptions(rows)).toEqual(["Not started", "Committed", "Mystery custom"]);
  });

  it("status vocab is all canonical statuses plus present custom statuses", () => {
    const vocab = deriveStatusVocab(rows);
    expect(vocab).toContain("Not started");
    expect(vocab).toContain("Committed");
    expect(vocab).toContain("Mystery custom");
    // canonical ones come before the custom tail
    expect(vocab.indexOf("Mystery custom")).toBe(vocab.length - 1);
  });
});

describe("filterAndSortInvestors", () => {
  const rows = [
    row({ id: 1, name: "Sequoia", type: "Fund", status: "Committed", starred: true, fit: 9, tier: "A" }),
    row({ id: 2, name: "a16z", type: "Fund", status: "Not started", fit: 3, tier: "B" }),
    row({ id: 3, name: "Random Angel", type: "Angel", status: "Replied", fit: 8, notes: "knows founder" }),
  ];
  const sort: SortState = { key: "name", dir: "asc" };

  it("with empty filters returns all rows sorted by name (localeCompare)", () => {
    const out = filterAndSortInvestors(rows, filters(), sort, now);
    // localeCompare is locale-aware: "a16z" sorts ahead of the capitalised names.
    expect(out.map((r) => r.name)).toEqual([...rows].map((r) => r.name).sort((x, y) => x.localeCompare(y)));
    expect(out).toHaveLength(3);
  });

  it("query matches name/notes case-insensitively", () => {
    expect(filterAndSortInvestors(rows, filters({ query: "founder" }), sort, now).map((r) => r.id)).toEqual([3]);
    expect(filterAndSortInvestors(rows, filters({ query: "SEQUOIA" }), sort, now).map((r) => r.id)).toEqual([1]);
  });

  it("starred filter keeps only shortlisted", () => {
    expect(filterAndSortInvestors(rows, filters({ starred: true }), sort, now).map((r) => r.id)).toEqual([1]);
  });

  it("type filter narrows to the chosen type", () => {
    expect(filterAndSortInvestors(rows, filters({ type: "Angel" }), sort, now).map((r) => r.id)).toEqual([3]);
  });

  it("status filter narrows to the chosen status", () => {
    expect(filterAndSortInvestors(rows, filters({ status: "Committed" }), sort, now).map((r) => r.id)).toEqual([1]);
  });

  it("fitMin keeps only fit >= 7", () => {
    expect(
      filterAndSortInvestors(rows, filters({ fitMin: true }), sort, now).map((r) => r.id).sort(),
    ).toEqual([1, 3]);
  });

  it("tiers filter keeps only matching tiers", () => {
    expect(filterAndSortInvestors(rows, filters({ tiers: ["A"] }), sort, now).map((r) => r.id)).toEqual([1]);
  });

  it("pending signal facet keeps only rows with a pending proposal", () => {
    const withPending = [...rows, row({ id: 4, name: "Pendo", hasPendingProposal: true })];
    expect(
      filterAndSortInvestors(withPending, filters({ signal: "pending" }), sort, now).map((r) => r.id),
    ).toEqual([4]);
  });
});
