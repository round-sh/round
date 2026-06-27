// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cancelTask,
  completeTask,
  createTask,
  rescheduleTask,
  setTaskPinned,
  updateTask,
} from "@/app/(app)/crm/tasks/actions";

import { useTaskActions } from "./use-task-actions";
import type { TaskTicket } from "./types";

// `useOptimistic` only exposes the patched value WHILE a transition is pending;
// it reverts to the base once the action settles (in the app, refresh() then
// feeds new server props). So the mocked actions return a controllable deferred
// we hold open to observe the optimistic state, then resolve to let it settle.
function deferred() {
  let resolve!: (v: { ok: true }) => void;
  const promise = new Promise<{ ok: true }>((r) => (resolve = r));
  return { promise, resolve };
}
let gate: ReturnType<typeof deferred>;

vi.mock("@/app/(app)/crm/tasks/actions", () => {
  const make = () => vi.fn(() => gate.promise);
  return {
    cancelTask: make(),
    completeTask: make(),
    createTask: make(),
    rescheduleTask: make(),
    reopenTask: make(),
    restoreTask: make(),
    setTaskPinned: make(),
    updateTask: make(),
  };
});

function task(p: Partial<TaskTicket> & { id: number }): TaskTicket {
  return {
    id: p.id,
    text: p.text ?? `task ${p.id}`,
    notes: null,
    bucket: p.bucket ?? "today",
    dueAt: p.dueAt ?? null,
    dueLabel: p.dueLabel ?? null,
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

function setup(open: TaskTicket[], done: TaskTicket[] = []) {
  const refresh = vi.fn();
  const setNotice = vi.fn();
  const hook = renderHook(() =>
    useTaskActions({
      open,
      done,
      investors: [{ id: 7, name: "Acme", logoSrc: null }],
      raise: { roundName: "Seed", gap: 1_000_000 },
      refresh,
      setNotice,
    }),
  );
  return { hook, refresh, setNotice };
}

/** Settle the open server action and flush the post-transition state. */
async function settle() {
  await act(async () => {
    gate.resolve({ ok: true });
    await Promise.resolve();
  });
}

beforeEach(() => {
  gate = deferred();
});
afterEach(() => {
  vi.clearAllMocks();
});

describe("useTaskActions optimistic transitions", () => {
  it("setDone(true) marks the row done and flags it leaving while pending", async () => {
    const { hook } = setup([task({ id: 1, status: "open" }), task({ id: 2, status: "open" })]);

    act(() => {
      hook.result.current.setDone(task({ id: 1, status: "open" }), true);
    });

    expect(hook.result.current.items.find((t) => t.id === 1)?.status).toBe("done");
    expect(hook.result.current.leaving.has(1)).toBe(true);
    expect(completeTask).toHaveBeenCalledWith(1);
    await settle();
  });

  it("setDone(false) reopens a done row", async () => {
    const { hook } = setup([], [task({ id: 9, status: "done" })]);
    act(() => {
      hook.result.current.setDone(task({ id: 9, status: "done" }), false);
    });
    expect(hook.result.current.items.find((t) => t.id === 9)?.status).toBe("open");
    await settle();
  });

  it("togglePin flips the pinned flag optimistically", async () => {
    const { hook } = setup([task({ id: 1, pinned: false })]);
    act(() => {
      hook.result.current.togglePin(task({ id: 1, pinned: false }));
    });
    expect(hook.result.current.items.find((t) => t.id === 1)?.pinned).toBe(true);
    expect(setTaskPinned).toHaveBeenCalledWith(1, true);
    await settle();
  });

  it("reschedule patches dueAt and re-buckets", async () => {
    const { hook } = setup([task({ id: 1, dueAt: null })]);
    act(() => {
      hook.result.current.reschedule(task({ id: 1, dueAt: null }), "2026-06-25");
    });
    expect(hook.result.current.items.find((t) => t.id === 1)?.dueAt).toBe("2026-06-25");
    expect(rescheduleTask).toHaveBeenCalledWith(1, "2026-06-25");
    await settle();
  });

  it("cancel sets status canceled and offers an undo notice", async () => {
    const { hook, setNotice } = setup([task({ id: 1 })]);
    act(() => {
      hook.result.current.cancel(task({ id: 1 }));
    });
    expect(hook.result.current.items.find((t) => t.id === 1)?.status).toBe("canceled");
    expect(cancelTask).toHaveBeenCalledWith(1);
    await settle();
    const call = setNotice.mock.calls.at(-1)?.[0];
    expect(call?.text).toContain("canceled");
    expect(typeof call?.onUndo).toBe("function");
  });

  it("saveText no-ops on an unchanged title and applies a trimmed change", async () => {
    const { hook, refresh } = setup([task({ id: 1, text: "old" })]);
    act(() => {
      hook.result.current.saveText(task({ id: 1, text: "old" }), "  old  ");
    });
    // Unchanged → no optimistic write, no server call.
    expect(updateTask).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    act(() => {
      hook.result.current.saveText(task({ id: 1, text: "old" }), "  new title ");
    });
    expect(hook.result.current.items.find((t) => t.id === 1)?.text).toBe("new title");
    expect(updateTask).toHaveBeenCalledWith(1, { text: "  new title " });
    await settle();
  });

  it("quickAdd prepends a temp ticket with resolved investor", async () => {
    const { hook } = setup([task({ id: 1 })]);
    act(() => {
      hook.result.current.quickAdd({ text: "ping Acme", investorId: 7, dueAt: null });
    });
    const first = hook.result.current.items[0];
    expect(first.text).toBe("ping Acme");
    expect(first.investorName).toBe("Acme");
    expect(first.id).toBeLessThan(0);
    expect(createTask).toHaveBeenCalled();
    await settle();
  });

  it("celebrates inbox zero when the last open task is completed", async () => {
    const { hook, setNotice } = setup([task({ id: 1, status: "open" })]);
    act(() => {
      hook.result.current.setDone(task({ id: 1, status: "open" }), true);
    });
    // celebrateCompletion runs inside the transition, after completeTask resolves.
    await settle();
    const call = setNotice.mock.calls.at(-1)?.[0];
    expect(call?.tone).toBe("celebrate");
    expect(call?.text).toContain("Inbox zero");
  });
});
