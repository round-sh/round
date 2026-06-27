// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saveProposalDraftEdit = vi.fn();
const regenerateOutreachDraft = vi.fn();

vi.mock("@/app/(app)/crm/outreach/actions", () => ({
  saveProposalDraftEdit: (...args: unknown[]) => saveProposalDraftEdit(...args),
  regenerateOutreachDraft: (...args: unknown[]) => regenerateOutreachDraft(...args),
}));

import { useReviewDraft } from "./use-review-draft";

type Props = {
  id: number;
  serverSubject: string | null;
  serverBody: string | null;
  onResolved: () => void;
};

beforeEach(() => {
  saveProposalDraftEdit.mockReset().mockResolvedValue({ ok: true });
  regenerateOutreachDraft.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => vi.clearAllMocks());

function setup(over: Partial<Props> = {}) {
  const onResolved = vi.fn();
  const initial: Props = {
    id: 7,
    serverSubject: "Hello",
    serverBody: "Body text",
    onResolved,
    ...over,
  };
  const view = renderHook((p: Props) => useReviewDraft(p), { initialProps: initial });
  return { ...view, onResolved };
}

describe("useReviewDraft", () => {
  it("seeds the buffer from the server draft and starts clean", () => {
    const { result } = setup();
    expect(result.current.subject).toBe("Hello");
    expect(result.current.body).toBe("Body text");
    expect(result.current.dirty).toBe(false);
    expect(result.current.working).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("coerces null server values to empty strings", () => {
    const { result } = setup({ serverSubject: null, serverBody: null });
    expect(result.current.subject).toBe("");
    expect(result.current.body).toBe("");
  });

  it("becomes dirty on a local edit and revert restores the server values", () => {
    const { result } = setup();
    act(() => result.current.setSubject("Edited subject"));
    expect(result.current.dirty).toBe(true);
    act(() => result.current.revert());
    expect(result.current.subject).toBe("Hello");
    expect(result.current.body).toBe("Body text");
    expect(result.current.dirty).toBe(false);
  });

  it("keeps a local edit while the server draft is unchanged", () => {
    const { result, rerender } = setup();
    act(() => result.current.setBody("my edit"));
    rerender({ id: 7, serverSubject: "Hello", serverBody: "Body text", onResolved: vi.fn() });
    expect(result.current.body).toBe("my edit");
    expect(result.current.dirty).toBe(true);
  });

  it("re-seeds the buffer when a regenerate hands back a fresh server draft", () => {
    const { result, rerender } = setup();
    act(() => result.current.setSubject("stale local edit"));
    rerender({
      id: 7,
      serverSubject: "Regenerated subject",
      serverBody: "Regenerated body",
      onResolved: vi.fn(),
    });
    expect(result.current.subject).toBe("Regenerated subject");
    expect(result.current.body).toBe("Regenerated body");
    expect(result.current.dirty).toBe(false);
  });

  it("re-seeds BOTH fields when only one server value changes (no Frankenstein draft)", () => {
    const { result, rerender } = setup();
    act(() => result.current.setBody("stale local body"));
    // Server hands back a new subject but the SAME body — the body must still
    // reset, never mix a fresh subject with the founder's stale body.
    rerender({ id: 7, serverSubject: "Fresh subject", serverBody: "Body text", onResolved: vi.fn() });
    expect(result.current.subject).toBe("Fresh subject");
    expect(result.current.body).toBe("Body text");
    expect(result.current.dirty).toBe(false);
  });

  it("falls back to specific copy when save/regenerate fail without an error string", async () => {
    saveProposalDraftEdit.mockResolvedValue({ ok: false });
    regenerateOutreachDraft.mockResolvedValue({ ok: false });
    const { result } = setup();
    act(() => result.current.save());
    await waitFor(() => expect(result.current.error).toBe("Couldn't save — try again."));
    act(() => result.current.regenerate());
    await waitFor(() => expect(result.current.error).toBe("Couldn't regenerate — try again."));
  });

  it("save calls the action with the live buffer and resolves on ok", async () => {
    const { result, onResolved } = setup();
    act(() => result.current.setSubject("New subject"));
    act(() => result.current.save());
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(saveProposalDraftEdit).toHaveBeenCalledWith(7, {
      subject: "New subject",
      body: "Body text",
    });
    expect(result.current.error).toBeNull();
  });

  it("save surfaces the action error and does not resolve", async () => {
    saveProposalDraftEdit.mockResolvedValue({ ok: false, error: "boom" });
    const { result, onResolved } = setup();
    act(() => result.current.save());
    await waitFor(() => expect(result.current.error).toBe("boom"));
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("regenerate passes the instruction, clears it, and resolves on ok", async () => {
    const { result, onResolved } = setup();
    act(() => result.current.setInstruction("lead with the pilot"));
    act(() => result.current.regenerate("lead with the pilot"));
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(regenerateOutreachDraft).toHaveBeenCalledWith(7, "lead with the pilot");
    expect(result.current.instruction).toBe("");
  });

  it("regenerate keeps the instruction when the action fails", async () => {
    regenerateOutreachDraft.mockResolvedValue({ ok: false, error: "nope" });
    const { result } = setup();
    act(() => result.current.setInstruction("keep me"));
    act(() => result.current.regenerate("keep me"));
    await waitFor(() => expect(result.current.error).toBe("nope"));
    expect(result.current.instruction).toBe("keep me");
  });
});
