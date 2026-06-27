"use client";

import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Lets a route layout project controls into the app header. <HeaderSlotTarget>
 * (inside AppHeader) registers a DOM node; <HeaderSlot> portals its children
 * there. A portal — not a context-passed ReactNode — so the children keep their
 * React-tree position (e.g. under RoundProvider) and their contexts keep
 * working. When zen mode unmounts the header, the target ref cleanup nulls the
 * node and the slot renders nothing until the header returns.
 */

type SlotCtx = {
  target: HTMLElement | null;
  setTarget: (el: HTMLElement | null) => void;
};

const Ctx = createContext<SlotCtx | null>(null);

export function HeaderSlotProvider({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  return <Ctx.Provider value={{ target, setTarget }}>{children}</Ctx.Provider>;
}

function useSlot(): SlotCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("Header slot components must be used within <HeaderSlotProvider>");
  return ctx;
}

/** The drop point inside AppHeader. */
export function HeaderSlotTarget() {
  const { setTarget } = useSlot();
  return <div className="peer flex min-w-0 items-center gap-1 empty:hidden" ref={setTarget} />;
}

/** Render children into the header's slot target (no-op while the header is hidden). */
export function HeaderSlot({ children }: { children: React.ReactNode }) {
  const { target } = useSlot();
  return target ? createPortal(children, target) : null;
}
