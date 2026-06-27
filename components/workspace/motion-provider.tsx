"use client";

import { MotionConfig } from "motion/react";

import { transition } from "@/lib/motion";

/**
 * App-wide motion defaults. `reducedMotion="user"` makes every motion
 * component honor the OS "reduce motion" setting (transforms collapse, only
 * opacity animates) without each call site opting in.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={transition.fade}>
      {children}
    </MotionConfig>
  );
}
