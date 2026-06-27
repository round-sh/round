"use client";

import { createContext, useContext, useRef, useState } from "react";

import { useSidebar } from "@/components/ui/sidebar";

type ZenCtx = {
  /** Distraction-free mode: sidebar + header hidden, content fills the window. */
  zen: boolean;
  toggleZen: () => void;
  setZen: (on: boolean) => void;
};

const Ctx = createContext<ZenCtx | null>(null);

export function useZen(): ZenCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useZen must be used within <ZenProvider>");
  return ctx;
}

/**
 * Owns "zen" (distraction-free) mode. Entering zen collapses the left sidebar by
 * driving the sidebar's own off-canvas state (so its content/state survive), and
 * the header unmounts itself via {@link useZen}. Exiting restores the sidebar to
 * whatever it was before zen. Must sit inside <SidebarProvider>.
 */
export function ZenProvider({ children }: { children: React.ReactNode }) {
  const { open, setOpen } = useSidebar();
  const [zen, setZenState] = useState(false);
  // Remember the sidebar's open state at the moment zen turned on, so exiting
  // restores it (rather than always re-opening).
  const prevSidebarOpen = useRef(true);

  const setZen = (on: boolean) => {
    setZenState((cur) => {
      if (on === cur) return cur;
      if (on) {
        prevSidebarOpen.current = open;
        setOpen(false);
      } else {
        setOpen(prevSidebarOpen.current);
      }
      return on;
    });
  };

  const toggleZen = () => setZen(!zen);

  return <Ctx.Provider value={{ zen, toggleZen, setZen }}>{children}</Ctx.Provider>;
}
