"use client";

import { useEffect, useRef } from "react";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { LastMove } from "./pipeline-client";

export type Notice = {
  tone: "default" | "warning" | "error" | "celebrate" | "hint";
  text: string;
  undoMove?: LastMove;
};

/** Confetti burst, hand-rolled with the Web Animations API — no dependency. */
function ConfettiBurst() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const colors = ["#84cc16", "#10b981", "#f59e0b", "#8b5cf6", "#0ea5e9"];
    const particles: HTMLSpanElement[] = [];
    for (let i = 0; i < 24; i++) {
      const p = document.createElement("span");
      const size = 4 + (i % 4) * 2;
      p.style.cssText = `position:absolute;left:50%;top:50%;width:${size}px;height:${size}px;border-radius:${i % 2 ? "50%" : "1px"};background:${colors[i % colors.length]};pointer-events:none;`;
      host.appendChild(p);
      particles.push(p);
      const angle = (i / 24) * Math.PI * 2 + Math.random() * 0.5;
      const dist = 60 + Math.random() * 90;
      p.animate(
        [
          { transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
          {
            transform: `translate(${Math.cos(angle) * dist - 50}%, ${Math.sin(angle) * dist - 140}%) scale(0.4) rotate(${Math.random() * 360}deg)`,
            opacity: 0,
          },
        ],
        { duration: 900 + Math.random() * 400, easing: "cubic-bezier(0.15,0.6,0.4,1)", fill: "forwards" },
      );
    }
    const t = setTimeout(() => particles.forEach((p) => p.remove()), 1500);
    return () => {
      clearTimeout(t);
      particles.forEach((p) => p.remove());
    };
  }, []);
  return <div ref={ref} className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden />;
}

/**
 * The single feedback slot under the board: undo after a move, warnings that
 * keep their undo, errors, hints, and the commit celebration. Auto-dismisses
 * after 6s (errors stick around for 10s).
 */
export function NoticeBar({
  notice,
  onDismiss,
  onUndo,
}: {
  notice: Notice | null;
  onDismiss: () => void;
  /** Optional — only surfaces (the board) that emit `undoMove` notices wire it. */
  onUndo?: (move: LastMove) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!notice) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onDismiss, notice.tone === "error" ? 10000 : 6000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice]);

  if (!notice) return null;

  return (
    <div
      className={cn(
        "absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg border bg-card px-4 py-2 text-sm shadow-lg",
        notice.tone === "error" && "border-rose-500/40 text-rose-700 dark:text-rose-300",
        notice.tone === "warning" && "border-amber-500/40 text-amber-700 dark:text-amber-300",
        notice.tone === "celebrate" && "border-primary/50",
        notice.tone === "hint" && "text-muted-foreground",
      )}
    >
      {notice.tone === "celebrate" && <ConfettiBurst />}
      <span className={cn(notice.tone === "celebrate" && "font-medium text-primary")}>
        {notice.text}
      </span>
      {notice.undoMove && onUndo && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5"
          onClick={() => onUndo(notice.undoMove!)}
        >
          <RotateCcw className="size-3.5" /> Undo
        </Button>
      )}
    </div>
  );
}
