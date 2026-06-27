"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { CalendarClock, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { localIso } from "@/lib/crm/dates";
import { riseVariants } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Faster cascade than the section default — the chips read as one quick fan. */
const chipStagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.03, delayChildren: 0.02 } },
};

/** Quick reschedule chips relative to now. */
function quickDates(): { label: string; value: string }[] {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  // Upcoming Saturday (today if it's already Saturday).
  const weekend = new Date(today);
  weekend.setDate(today.getDate() + ((6 - today.getDay() + 7) % 7));
  const nextWeek = new Date(today);
  nextWeek.setDate(today.getDate() + 7);
  return [
    { label: "Today", value: localIso(today) },
    { label: "Tomorrow", value: localIso(tomorrow) },
    { label: "This weekend", value: localIso(weekend) },
    { label: "Next week", value: localIso(nextWeek) },
  ];
}

/**
 * Reschedule control: one-tap chips + a native date picker (the app has no
 * calendar component; native `type=date` is the established pattern). Wraps any
 * trigger; calls `onPick` with a YYYY-MM-DD string or null to clear the date.
 */
export function SnoozePopover({
  dueAt,
  onPick,
  children,
  align = "end",
}: {
  dueAt: string | null;
  onPick: (dueAt: string | null) => void;
  children: React.ReactNode;
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);

  function pick(value: string | null) {
    setOpen(false);
    onPick(value);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-52 p-1.5">
        <motion.div
          className="flex flex-col"
          variants={chipStagger}
          initial="hidden"
          animate="visible"
        >
          {quickDates().map((q) => (
            <motion.button
              key={q.label}
              type="button"
              variants={riseVariants}
              onClick={() => pick(q.value)}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent/10"
            >
              <CalendarClock className="size-3.5 text-muted-foreground" />
              {q.label}
            </motion.button>
          ))}
          <motion.div variants={riseVariants} className="my-1 border-t" />
          <motion.div
            variants={riseVariants}
            className="flex items-center gap-1.5 px-1 py-0.5"
          >
            <Input
              type="date"
              defaultValue={dueAt ? dueAt.slice(0, 10) : ""}
              onChange={(e) => pick(e.target.value || null)}
              className="h-7 text-xs"
              aria-label="Pick a due date"
            />
          </motion.div>
          {dueAt && (
            <motion.button
              type="button"
              variants={riseVariants}
              onClick={() => pick(null)}
              className={cn(
                "mt-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                "text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive",
              )}
            >
              <X className="size-3.5" /> Clear due date
            </motion.button>
          )}
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}
