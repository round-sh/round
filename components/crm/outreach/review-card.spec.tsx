// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OutreachContextManifest } from "@/lib/crm/outreach-context";

vi.mock("@/app/(app)/crm/outreach/actions", () => ({
  approveOutreachDraft: vi.fn().mockResolvedValue({ ok: true }),
  dismissOutreachDraft: vi.fn().mockResolvedValue({ ok: true }),
  saveProposalDraftEdit: vi.fn().mockResolvedValue({ ok: true }),
  regenerateOutreachDraft: vi.fn().mockResolvedValue({ ok: true }),
}));

import { ReviewCard } from "./review-card";
import type { OutreachDraftProposal } from "./types";

const ctx: OutreachContextManifest = {
  signals: { count: 2, latest: "2026-06-14T00:00:00.000Z", stale: false },
  meetings: { count: 1, latest: "2026-06-10T00:00:00.000Z" },
  objections: { count: 0 },
  companyDocs: { present: true, files: ["deck.pdf"] },
  round: { name: "Seed" },
  recipient: { name: "Ada Lovelace", role: "Partner" },
  gaps: ["No recent traction note"],
};

const proposal: OutreachDraftProposal = {
  id: 42,
  investorId: 9,
  investorName: "Acme Ventures",
  logoSrc: null,
  kind: "intro-request",
  summary: "Intro request to Acme",
  subject: "Quick intro?",
  body: "Hi there,\n\nWe just shipped X.",
  context: ctx,
  lastInstruction: "make it warmer",
  impactLabel: "$500k",
  createdAt: "2026-06-20T00:00:00.000Z",
};

afterEach(() => cleanup());

describe("ReviewCard render-smoke", () => {
  it("renders the draft workspace with subject, body, kind, investor and objectives", () => {
    render(
      <ReviewCard proposal={proposal} onResolved={vi.fn()} onOpenInvestor={vi.fn()} />,
    );

    expect(screen.getByDisplayValue("Quick intro?")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/We just shipped X\./)).toBeInTheDocument();
    expect(screen.getByText("Intro request")).toBeInTheDocument();
    expect(screen.getAllByText("Acme Ventures").length).toBeGreaterThan(0);
    expect(screen.getByText(/Aiming for:/)).toBeInTheDocument();
    expect(screen.getByText(/Last steer:/)).toBeInTheDocument();
    // Regenerate presets present.
    expect(screen.getByText("Shorter")).toBeInTheDocument();
  });

  it("shows Save edits / Unsaved edits only after the founder edits the draft", () => {
    render(
      <ReviewCard proposal={proposal} onResolved={vi.fn()} onOpenInvestor={vi.fn()} />,
    );
    expect(screen.queryByText("Save edits")).not.toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue("Quick intro?"), {
      target: { value: "Edited subject" },
    });
    expect(screen.getByText("Save edits")).toBeInTheDocument();
    expect(screen.getByText("Unsaved edits")).toBeInTheDocument();
  });

  it("expands the context manifest panel and shows chips + gaps", () => {
    render(
      <ReviewCard proposal={proposal} onResolved={vi.fn()} onOpenInvestor={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("What the agent used"));
    expect(screen.getByText("To: Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Seed")).toBeInTheDocument();
    expect(screen.getByText("No recent traction note")).toBeInTheDocument();
  });
});
