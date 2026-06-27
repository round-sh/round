/**
 * Copy text to the clipboard, resilient to the browser quirks that make
 * `navigator.clipboard.writeText` throw in practice:
 *
 *  - "Document is not focused": fires when the call runs while focus sits
 *    elsewhere (devtools open, a closing Radix menu/portal, an iframe). We
 *    re-focus the window first, then fall back to a hidden-textarea +
 *    `execCommand("copy")` which works without document focus.
 *  - Insecure contexts / unsupported APIs: `navigator.clipboard` is undefined,
 *    so we go straight to the legacy path.
 *
 * Always resolves (never throws) so callers can drive UI off the boolean
 * instead of wrapping every call in try/catch.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  // Re-acquire focus so the async clipboard API doesn't reject with
  // "Document is not focused" when triggered from a menu/portal handler.
  try {
    window.focus();
  } catch {
    // Focusing can be denied in some embedded contexts; ignore and continue.
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy execCommand path below.
    }
  }

  return legacyCopy(text);
}

/** Hidden-textarea fallback for insecure contexts / unfocused documents. */
function legacyCopy(text: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
