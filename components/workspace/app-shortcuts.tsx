"use client";

import { useEffect } from "react";

import { useTerminal } from "@/components/terminal/terminal-provider";
import { useZen } from "@/components/workspace/zen-provider";

/**
 * App-level (chrome) keyboard shortcuts, registered while the workspace is open:
 *   ⌘/Ctrl+T  → new terminal tab (overrides the browser's new-tab default)
 *   T         → toggle the terminal dock
 *   F         → toggle zen / distraction-free mode
 *   Esc       → exit zen (when active)
 *
 * Bare T/F/Esc are gated to non-editable focus, so typing into a form field or
 * the terminal is never hijacked. Renders nothing.
 */
export function AppShortcuts() {
  const { toggle, newSession } = useTerminal();
  const { zen, toggleZen, setZen } = useZen();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      // ⌘T / Ctrl+T: new terminal tab, regardless of focus. Beats the browser's
      // new-tab default (preventDefault works in the bubble phase too).
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        newSession();
        return;
      }

      // Remaining shortcuts are bare keys — never fire with a modifier held, and
      // never while typing into an input/terminal/editor. Check both the focused
      // element and the event target: Monaco can keep focus on a wrapper div, so
      // activeElement alone misses it.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditable(document.activeElement) || isEditable(e.target as Element | null)) return;

      const k = e.key.toLowerCase();
      if (k === "t" && !e.repeat) {
        e.preventDefault();
        toggle();
      } else if (k === "f" && !e.repeat) {
        e.preventDefault();
        toggleZen();
      } else if (e.key === "Escape" && zen) {
        e.preventDefault();
        setZen(false);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [toggle, newSession, zen, toggleZen, setZen]);

  return null;
}

/**
 * True when the element accepts text entry, so bare-key shortcuts should defer.
 * xterm's focus sink is a <textarea>, so a focused terminal is covered here.
 * Monaco (the file editor) can hold focus on its wrapper div rather than its
 * hidden textarea, so treat focus anywhere inside `.monaco-editor` as typing;
 * likewise any ARIA text widget.
 */
function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  const role = el.getAttribute?.("role");
  if (role === "textbox" || role === "searchbox" || role === "combobox") return true;
  if (el.closest?.(".monaco-editor")) return true;
  return false;
}
