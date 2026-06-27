// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { isTypingTarget, useKeydownListener } from "./use-keydown-listener";

function press(key: string, target: EventTarget = window): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

describe("isTypingTarget", () => {
  it("is true for inputs/textareas, false for other elements", () => {
    const input = document.createElement("input");
    const div = document.createElement("div");
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(div)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("useKeydownListener", () => {
  it("fires the handler on a window keydown", () => {
    const handler = vi.fn();
    renderHook(() => useKeydownListener(handler));
    press("j");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores keys while typing in a field", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    const handler = vi.fn();
    renderHook(() => useKeydownListener(handler));
    press("j", input); // bubbles to window with target=input
    expect(handler).not.toHaveBeenCalled();
    input.remove();
  });

  it("does nothing when disabled", () => {
    const handler = vi.fn();
    renderHook(() => useKeydownListener(handler, { enabled: false }));
    press("j");
    expect(handler).not.toHaveBeenCalled();
  });

  it("removes its listener on unmount", () => {
    const handler = vi.fn();
    const { unmount } = renderHook(() => useKeydownListener(handler));
    unmount();
    press("j");
    expect(handler).not.toHaveBeenCalled();
  });
});
