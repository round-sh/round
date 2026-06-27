// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useEnrichmentRunner, type EnrichmentActions } from "./use-enrichment-runner";

// The hook imports the server-action module at the top; mock it so importing
// the hook never pulls in the db/server graph. The tests inject their own
// actions via the `actions` option, but the module must still resolve.
vi.mock("@/app/(app)/crm/investors/actions", () => ({
  researchFundAction: vi.fn(),
  researchPeopleAction: vi.fn(),
  refreshInvestorSignals: vi.fn(),
  composeEnrichmentAction: vi.fn(),
  approveEnrichment: vi.fn(),
  rejectEnrichment: vi.fn(),
}));

/** A deferred promise so a test can hold a server action open mid-run. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function mockActions(over: Partial<EnrichmentActions> = {}): EnrichmentActions {
  return {
    researchFund: vi.fn(async () => ({ ok: true, research: { x: 1 } as never, sources: ["s1"] })),
    researchPeople: vi.fn(async () => ({ ok: true, people: { y: 2 } as never, sources: ["s2"] })),
    refreshSignals: vi.fn(async () => ({ ok: true })),
    compose: vi.fn(async () => ({
      ok: true,
      proposalId: 42,
      fields: [{ key: "about", label: "About", old: null, next: "new" }],
      skippedAi: false,
    })),
    approve: vi.fn(async () => ({ ok: true })),
    reject: vi.fn(async () => ({ ok: true })),
    ...over,
  };
}

function setup(actions: EnrichmentActions) {
  const onNotice = vi.fn();
  const onSheetRefresh = vi.fn();
  const hook = renderHook(() => useEnrichmentRunner({ onNotice, onSheetRefresh, actions }));
  return { ...hook, onNotice, onSheetRefresh };
}

describe("useEnrichmentRunner — single run", () => {
  it("starts idle", () => {
    const { result } = setup(mockActions());
    expect(result.current.run.mode).toBe("idle");
    expect(result.current.busy).toBe(false);
    expect(result.current.currentReview).toBeNull();
  });

  it("enters single mode while running, then lands a review", async () => {
    const composeGate = deferred<{ ok: true; proposalId: number; fields: never[]; skippedAi: boolean }>();
    const actions = mockActions({
      compose: vi.fn(() => composeGate.promise as never),
    });
    const { result } = setup(actions);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.startSingle(7, "Acme", "Fund");
    });

    // Mid-run: single mode is active and busy.
    await waitFor(() => expect(result.current.run.mode).toBe("single"));
    expect(result.current.busy).toBe(true);
    if (result.current.run.mode === "single") {
      expect(result.current.run.id).toBe(7);
      expect(result.current.run.name).toBe("Acme");
    }

    // Release compose -> review lands, run returns to idle.
    await act(async () => {
      composeGate.resolve({
        ok: true,
        proposalId: 42,
        fields: [{ key: "about" } as never],
        skippedAi: false,
      });
      await pending;
    });

    expect(result.current.run.mode).toBe("idle");
    expect(result.current.busy).toBe(false);
    expect(result.current.currentReview?.proposalId).toBe(42);
    expect(result.current.reviewTotal).toBe(1);
    expect(result.current.reviewIndex).toBe(0);
  });

  it("cancel between steps ends the run with a cancelled notice and no review", async () => {
    const fundGate = deferred<{ ok: true; research: never; sources: string[] }>();
    const actions = mockActions({
      researchFund: vi.fn(() => fundGate.promise as never),
    });
    const { result, onNotice } = setup(actions);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.startSingle(1, "Beta");
    });
    await waitFor(() => expect(result.current.run.mode).toBe("single"));

    act(() => result.current.cancel());
    await act(async () => {
      fundGate.resolve({ ok: true, research: {} as never, sources: [] });
      await pending;
    });

    expect(result.current.run.mode).toBe("idle");
    expect(result.current.currentReview).toBeNull();
    expect(onNotice).toHaveBeenCalledWith({ tone: "hint", text: "Enrichment cancelled." });
  });

  it("empty compose result fires the up-to-date notice, no review", async () => {
    const actions = mockActions({
      compose: vi.fn(async () => ({ ok: true, proposalId: undefined, fields: [], skippedAi: false })),
    });
    const { result, onNotice } = setup(actions);
    await act(async () => {
      await result.current.startSingle(3, "Gamma");
    });
    expect(result.current.currentReview).toBeNull();
    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "hint", text: expect.stringContaining("Gamma") }),
    );
  });

  it("all-fail run surfaces an error notice", async () => {
    const actions = mockActions({
      researchFund: vi.fn(async () => ({ ok: false, error: "boom" })),
      researchPeople: vi.fn(async () => ({ ok: false })),
      refreshSignals: vi.fn(async () => ({ ok: false })),
    });
    const { result, onNotice } = setup(actions);
    await act(async () => {
      await result.current.startSingle(4, "Delta");
    });
    expect(onNotice).toHaveBeenCalledWith({ tone: "error", text: "boom" });
    expect(actions.compose).not.toHaveBeenCalled();
  });
});

describe("useEnrichmentRunner — bulk run", () => {
  it("walks targets, reports progress, collects reviews", async () => {
    const actions = mockActions();
    const { result } = setup(actions);
    await act(async () => {
      await result.current.startBulk([
        { id: 1, name: "One", type: "Fund" },
        { id: 2, name: "Two", type: "Angel" },
      ]);
    });
    expect(actions.researchFund).toHaveBeenCalledTimes(2);
    expect(result.current.run.mode).toBe("idle");
    expect(result.current.reviewTotal).toBe(2);
    expect(result.current.currentReview).not.toBeNull();
  });

  it("no-op on empty target list", async () => {
    const actions = mockActions();
    const { result } = setup(actions);
    await act(async () => {
      await result.current.startBulk([]);
    });
    expect(actions.researchFund).not.toHaveBeenCalled();
    expect(result.current.run.mode).toBe("idle");
  });
});

describe("useEnrichmentRunner — review queue", () => {
  async function withReview() {
    const actions = mockActions();
    const ctx = setup(actions);
    await act(async () => {
      await ctx.result.current.startSingle(9, "Reviewable");
    });
    return { ...ctx, actions };
  }

  it("approve applies, refreshes sheet, advances the queue", async () => {
    const { result, onSheetRefresh, actions } = await withReview();
    expect(result.current.currentReview).not.toBeNull();
    await act(async () => {
      await result.current.approveCurrent(["about"]);
    });
    expect(actions.approve).toHaveBeenCalledWith(42, ["about"]);
    expect(onSheetRefresh).toHaveBeenCalled();
    expect(result.current.currentReview).toBeNull();
  });

  it("reject advances the queue without refreshing the sheet", async () => {
    const { result, onSheetRefresh, actions } = await withReview();
    await act(async () => {
      await result.current.rejectCurrent();
    });
    expect(actions.reject).toHaveBeenCalledWith(42);
    expect(onSheetRefresh).not.toHaveBeenCalled();
    expect(result.current.currentReview).toBeNull();
  });

  it("approve failure surfaces an error notice and keeps the review", async () => {
    const actions = mockActions({ approve: vi.fn(async () => ({ ok: false, error: "nope" })) });
    const ctx = setup(actions);
    await act(async () => {
      await ctx.result.current.startSingle(9, "Reviewable");
    });
    await act(async () => {
      await ctx.result.current.approveCurrent(["about"]);
    });
    expect(ctx.onNotice).toHaveBeenCalledWith({ tone: "error", text: "nope" });
    expect(ctx.result.current.currentReview).not.toBeNull();
  });
});
