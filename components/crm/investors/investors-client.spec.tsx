// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InvestorRow } from "./investors-table";

// Server-action modules pulled in transitively by the shell + its children.
vi.mock("@/app/(app)/crm/investors/actions", () => ({
  approveEnrichment: vi.fn(async () => ({ ok: true })),
  composeEnrichmentAction: vi.fn(async () => ({ ok: true })),
  createInvestor: vi.fn(async () => ({ ok: true, id: 1 })),
  importInvestors: vi.fn(async () => ({ ok: true })),
  refreshInvestorSignals: vi.fn(async () => ({ ok: true })),
  rejectEnrichment: vi.fn(async () => ({ ok: true })),
  researchFundAction: vi.fn(async () => ({ ok: true })),
  researchPeopleAction: vi.fn(async () => ({ ok: true })),
  setInvestorStarred: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/app/(app)/crm/pipeline/actions", () => ({
  updateInvestorStatus: vi.fn(async () => ({ ok: true })),
  getInvestorDetail: vi.fn(async () => null),
  logCommunication: vi.fn(async () => ({ ok: true })),
  setNextAction: vi.fn(async () => ({ ok: true })),
  updateInvestorNotes: vi.fn(async () => ({ ok: true })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { InvestorsClient } from "./investors-client";

function row(over: Partial<InvestorRow> & { id: number; name: string }): InvestorRow {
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
    ...over,
  };
}

const rows: InvestorRow[] = [
  row({ id: 1, name: "Sequoia Capital", type: "Fund", status: "Committed", rank: 1 }),
  row({ id: 2, name: "Acme Angels", type: "Angel", status: "Replied", rank: 2 }),
];

afterEach(() => vi.clearAllMocks());

describe("InvestorsClient render-smoke", () => {
  it("renders the toolbar + table rows without throwing", () => {
    render(<InvestorsClient rows={rows} capabilities={{ exa: true, anthropic: true }} />);
    expect(screen.getByText("Sequoia Capital")).toBeTruthy();
    expect(screen.getByText("Acme Angels")).toBeTruthy();
    // The search input the '/' shortcut targets is present.
    expect(
      screen.getByLabelText("Search investors by name, contact, or notes"),
    ).toBeTruthy();
  });

  it("renders the empty state when there are no investors", () => {
    render(<InvestorsClient rows={[]} capabilities={{ exa: false, anthropic: false }} />);
    expect(screen.getByText("No investors yet")).toBeTruthy();
  });
});
