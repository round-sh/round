import type { Transition, Variants } from "motion/react";

/**
 * Single source of truth for motion timing so every surface feels consistent.
 * Philosophy: fluid, not jello. Entrances ease-out, exits ease-in, durations
 * capped near 300ms, and springs are well-damped (little to no overshoot).
 *
 * High-frequency micro-states (button press, hover color, focus) stay in CSS —
 * these tokens are for orchestrated motion (panels, lists, reveals, gestures).
 */

/** Seconds. User-initiated motion stays at or under `slow`. */
export const duration = {
  fast: 0.15,
  base: 0.22,
  slow: 0.3,
} as const;

/** Cubic-bezier easing curves, as motion-compatible tuples. */
export const ease = {
  /** Entrances — decelerate into place. */
  out: [0.22, 1, 0.36, 1],
  /** Exits — accelerate away. */
  in: [0.4, 0, 1, 1],
  /** Symmetric transitions (e.g. crossfades, reflows). */
  inOut: [0.4, 0, 0.2, 1],
} as const;

/** Spring presets. Damping is high on purpose to avoid a bouncy/jello feel. */
export const spring = {
  /** No overshoot — for layout shifts and shared-element indicators. */
  soft: { type: "spring", stiffness: 420, damping: 42, mass: 0.9 },
  /** A whisper of bounce — for playful affordances like card lift. */
  gentle: { type: "spring", bounce: 0.12, duration: 0.38 },
} as const satisfies Record<string, Transition>;

export const transition = {
  enter: { duration: duration.base, ease: ease.out },
  exit: { duration: duration.fast, ease: ease.in },
  fade: { duration: duration.base, ease: ease.inOut },
  /** Success pulse — a multi-keyframe accent cue. Tween, not spring (springs
   *  only interpolate two keyframes). */
  pulse: { duration: 0.45, ease: ease.inOut },
} as const satisfies Record<string, Transition>;

/** Opacity-only fade — the safe default that also reads well reduced-motion. */
export const fadeVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transition.enter },
  exit: { opacity: 0, transition: transition.exit },
};

/** Rise + fade — for content reveals and dialogs. */
export const riseVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: transition.enter },
  exit: { opacity: 0, y: 6, transition: transition.exit },
};

/**
 * Stagger container for lists/sections. Keep child delay under 50ms so the
 * group reads as one motion, not a slow cascade.
 */
export const staggerContainer: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
};
