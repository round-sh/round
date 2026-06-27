import { useEffect, useRef } from "react";

/** True when focus is in a text field — keyboard shortcuts should stay out of the way. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable === true
  );
}

type Options = {
  /** Skip while the listener should be off (e.g. a sheet is open). Default true. */
  enabled?: boolean;
  /** Skip when the user is typing in a field. Default true. */
  ignoreWhenTyping?: boolean;
};

/**
 * A window `keydown` listener with the guards every keyboard-driven surface here
 * re-implemented by hand: ignore keys while the user is typing in a field, and
 * keep the handler in a ref so an inline closure doesn't re-subscribe on every
 * render (the `itemsRef` escape hatch the boards used). The handler still sees
 * fresh state each keypress; only `enabled` / `ignoreWhenTyping` re-bind.
 */
export function useKeydownListener(
  handler: (event: KeyboardEvent) => void,
  { enabled = true, ignoreWhenTyping = true }: Options = {},
): void {
  const handlerRef = useRef(handler);
  // Keep the ref current without writing it during render (which the React
  // compiler lint forbids); a keydown only ever fires after this effect.
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoreWhenTyping && isTypingTarget(event.target)) return;
      handlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, ignoreWhenTyping]);
}
