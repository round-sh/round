// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TasksBoard, type RaiseSummary } from "./tasks-board";
import type { TaskTicket } from "./types";

// next/navigation: the board only reads useRouter().refresh.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

// Server actions resolve OK — the smoke test never triggers them, but importing
// the real module pulls in server-only code, so stub the whole surface.
vi.mock("@/app/(app)/crm/tasks/actions", () => {
  const ok = vi.fn(async () => ({ ok: true }));
  return {
    cancelTask: ok,
    completeTask: ok,
    createTask: ok,
    rescheduleTask: ok,
    reopenTask: ok,
    restoreTask: ok,
    setTaskPinned: ok,
    updateTask: ok,
    approveTaskProposal: ok,
    dismissTaskProposal: ok,
  };
});

// The detail sheets are heavy (selects, server-action wiring) and not the
// subject here — stub to inert markers.
vi.mock("./task-sheet", () => ({ TaskSheet: () => null }));
vi.mock("@/components/crm/investor-sheet/investor-sheet", () => ({
  InvestorSheet: () => null,
}));

function task(p: Partial<TaskTicket> & { id: number }): TaskTicket {
  return {
    id: p.id,
    text: p.text ?? `task ${p.id}`,
    notes: null,
    bucket: p.bucket ?? "today",
    dueAt: p.dueAt ?? null,
    dueLabel: p.dueLabel ?? "Today",
    status: p.status ?? "open",
    pinned: p.pinned ?? false,
    investorId: p.investorId ?? null,
    investorName: p.investorName ?? null,
    logoSrc: null,
    stageLabel: p.stageLabel ?? null,
    stageStyle: null,
    impactLabel: p.impactLabel ?? null,
    impactScore: p.impactScore ?? 0,
    meeting: null,
    createdAt: null,
  };
}

const raise: RaiseSummary = {
  roundName: "Seed",
  gap: 1_500_000,
  secured: 500_000,
  securedCount: 2,
  inDiligence: 1,
};

describe("TasksBoard render smoke", () => {
  it("renders the header, hero, and a lane row without throwing", () => {
    render(
      <TasksBoard
        open={[
          task({ id: 1, text: "Email Acme partner", bucket: "overdue", dueLabel: "Overdue" }),
          task({ id: 2, text: "Send deck to Beta", bucket: "today" }),
        ]}
        done={[task({ id: 3, text: "Old task", status: "done" })]}
        suggestions={[]}
        proposals={[]}
        activeRoundName="Seed"
        investors={[{ id: 7, name: "Acme", logoSrc: null }]}
        raise={raise}
      />,
    );

    // Header open count.
    expect(screen.getByText(/open/i)).toBeInTheDocument();
    // Hero spotlights the first open task in Due mode.
    expect(screen.getByText("Right now")).toBeInTheDocument();
    expect(screen.getByText("Email Acme partner")).toBeInTheDocument();
    // The second open task renders as a lane row.
    expect(screen.getByText("Send deck to Beta")).toBeInTheDocument();
    // The raise stake line.
    expect(screen.getByText(/from closing your Seed/i)).toBeInTheDocument();
  });

  it("shows the terminal empty state when there is no open work", () => {
    render(
      <TasksBoard
        open={[]}
        done={[]}
        suggestions={[]}
        proposals={[]}
        activeRoundName="Seed"
        investors={[]}
        raise={raise}
      />,
    );
    expect(screen.getByText(/All clear/i)).toBeInTheDocument();
  });
});
