"use client";

import { Columns3, List } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Board ⇄ list switch. Client state (filters survive the toggle); the parent
 * mirrors the choice into `?view=` via history.replaceState so it's sticky.
 */
export function ViewToggle({
  view,
  onChange,
}: {
  view: "board" | "list";
  onChange: (view: "board" | "list") => void;
}) {
  const base =
    "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors";
  return (
    <div className="inline-flex items-center gap-0.5 rounded-lg border bg-card p-0.5">
      <button
        type="button"
        onClick={() => onChange("board")}
        className={cn(
          base,
          view === "board" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Columns3 className="size-3.5" /> Board
      </button>
      <button
        type="button"
        onClick={() => onChange("list")}
        className={cn(
          base,
          view === "list" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <List className="size-3.5" /> List
      </button>
    </div>
  );
}
