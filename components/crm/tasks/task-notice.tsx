"use client";

import { useEffect, useRef } from "react";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The single feedback slot under the Tasks board: undo after a cancel, and the
 * raise-aware completion celebration. Mirrors the pipeline's NoticeBar (same
 * hand-rolled confetti, same auto-dismiss) but decoupled from the board's move
 * type — it just takes text, a tone, and an optional undo callback.
 */
export type TaskNotice = {
  tone: "default" | "celebrate";
  text: string;
  onUndo?: () => void;
};

/** Confetti burst, hand-rolled with the Web Animations API — no dependency. */
function ConfettiBurst() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    // Restrained, on-brand palette (lime + emerald + amber) — the rare full-clear
    // burst should read intentional, not like a rainbow party popper.
    const colors = ["#84cc16", "#10b981", "#f59e0b"];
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

export function TaskNoticeBar({
  notice,
  onDismiss,
}: {
  notice: TaskNotice | null;
  onDismiss: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!notice) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onDismiss, 6000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice]);

  // The region is always mounted (only its content toggles) so the live region
  // is present when a notice arrives and screen readers announce it.
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed bottom-4 left-1/2 z-40 -translate-x-1/2"
    >
      {notice && (
        <div
          className={cn(
            "pointer-events-auto flex items-center gap-3 rounded-lg border bg-card px-4 py-2 text-sm shadow-lg",
            notice.tone === "celebrate" && "border-primary/50",
          )}
        >
          {notice.tone === "celebrate" && <ConfettiBurst />}
          <span className={cn(notice.tone === "celebrate" && "font-medium text-primary")}>
            {notice.text}
          </span>
          {notice.onUndo && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1.5"
              onClick={() => {
                notice.onUndo!();
                onDismiss();
              }}
            >
              <RotateCcw className="size-3.5" /> Undo
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
