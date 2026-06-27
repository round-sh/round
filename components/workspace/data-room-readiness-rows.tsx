"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowUpRight, Check } from "lucide-react";

import { staggerContainer, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { DataRoomSection } from "@/lib/workspace/dataroom-status";

import { ProposeDocButton } from "./propose-doc-button";

/** /files link to a workspace-relative path (server/client safe, no client import). */
function fileHref(relPath: string): string {
  return `/files?path=${encodeURIComponent(relPath)}`;
}

/**
 * A present/missing chip — lime check when filled, amber "empty" when not. The
 * row already animates in via the parent stagger, so the chip itself stays
 * static: a per-render scale pulse would read as "this just changed" on every
 * navigation back to /files when nothing actually did.
 */
function StatusChip({ present, fileCount }: { present: boolean; fileCount: number }) {
  if (present) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
        <Check className="size-3" />
        <span className="tabular-nums">{fileCount}</span> {fileCount === 1 ? "file" : "files"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
      empty
    </span>
  );
}

/**
 * The eight diligence-readiness rows, staggered in behind the global
 * reducedMotion="user" MotionConfig. Present sections jump into the tree;
 * empty ones fire an agent proposal to draft the doc.
 */
export function DataRoomReadinessRows({ sections }: { sections: DataRoomSection[] }) {
  return (
    <motion.ul
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="flex flex-col divide-y divide-border"
    >
      {sections.map((s) => (
        <motion.li
          key={s.section}
          variants={{
            hidden: { opacity: 0, y: 6 },
            visible: { opacity: 1, y: 0, transition: spring.gentle },
          }}
          className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
        >
          <span className="w-32 shrink-0 truncate text-sm text-foreground">{s.label}</span>
          <StatusChip present={s.present} fileCount={s.fileCount} />
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              s.present ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400",
            )}
          >
            {s.present ? null : `${s.label} — no files yet`}
          </span>
          <div className="shrink-0">
            {s.present ? (
              <Link
                href={fileHref(s.relPath)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Open
                <ArrowUpRight className="size-3.5" />
              </Link>
            ) : (
              <ProposeDocButton section={s.section} />
            )}
          </div>
        </motion.li>
      ))}
    </motion.ul>
  );
}
