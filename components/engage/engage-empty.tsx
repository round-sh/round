import { Check, Sparkles } from "lucide-react";
import { motion } from "motion/react";

import { spring } from "@/lib/motion";

import type { EngageWarmth } from "./types";

/**
 * The terminal "you're caught up" state — the reward for clearing the briefing.
 * The absence of more is the point (no "load more"). Closes on relationship
 * progress, not vanity. A distinct cold-start variant when nothing's synced yet.
 */
export function EngageEmpty({
  everSynced,
  warmth,
  selfHandleSet,
}: {
  everSynced: boolean;
  warmth: EngageWarmth;
  selfHandleSet: boolean;
}) {
  if (!everSynced) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card/40 px-6 py-16 text-center">
        <Sparkles className="size-6 text-primary" />
        <p className="font-heading text-lg font-normal text-foreground">Your briefing is empty — for now</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Hit <span className="font-medium text-foreground">Refresh</span> above to pull what your target investors
          and industry are posting, ranked by what moves your raise. Or from the project root:
        </p>
        <code className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-foreground">round twitter sync</code>
        {!selfHandleSet ? (
          <p className="max-w-md text-xs text-muted-foreground">
            Tip: set <span className="font-medium">selfHandle</span> in{" "}
            <span className="font-medium">company/x-feed.md</span> to light up &ldquo;who noticed you.&rdquo;
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.soft}
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card/40 px-6 py-16 text-center"
    >
      <motion.span
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ ...spring.soft, delay: 0.05 }}
        className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary"
      >
        <Check className="size-5" />
      </motion.span>
      <p className="font-heading text-lg font-normal text-foreground">You&rsquo;re caught up</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {warmth.touchesToday > 0
          ? `You banked ${warmth.touchesToday} ${warmth.touchesToday === 1 ? "touch" : "touches"} with your network today. That compounds.`
          : "Nothing else needs you right now. The next pull will surface what's new."}
      </p>
    </motion.div>
  );
}
