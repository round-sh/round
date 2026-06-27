"use client";

import * as React from "react";
import { CalendarPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * Monthly logging: pick the month, enter customers + MRR (seeded from the model
 * so it's confirm-or-correct), and it re-anchors the forecast. A stale state
 * (no current-month log yet) styles the trigger as a gentle nudge.
 */
export function LogMonth({
  defaultMonth,
  seedCustomers,
  seedMrr,
  onLog,
  stale,
  compact,
}: {
  defaultMonth: string; // "YYYY-MM"
  seedCustomers: number;
  seedMrr: number;
  onLog: (month: string, customers: number, mrr: number) => void;
  stale?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={stale ? "default" : "outline"}
          className={cn("h-7 gap-1.5 text-xs", compact && "h-6 px-2")}
        >
          <CalendarPlus className="size-3.5" /> {stale ? "Log this month" : "Log / edit a month"}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72">
        <PopoverHeader>
          <PopoverTitle>Log a month</PopoverTitle>
          <PopoverDescription>Your real numbers — they re-anchor the forecast.</PopoverDescription>
        </PopoverHeader>
        <LogForm
          defaultMonth={defaultMonth}
          seedCustomers={seedCustomers}
          seedMrr={seedMrr}
          onSave={(m, c, mrr) => {
            onLog(m, c, mrr);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function LogForm({
  defaultMonth,
  seedCustomers,
  seedMrr,
  onSave,
}: {
  defaultMonth: string;
  seedCustomers: number;
  seedMrr: number;
  onSave: (month: string, customers: number, mrr: number) => void;
}) {
  const [month, setMonth] = React.useState(defaultMonth);
  const [customers, setCustomers] = React.useState(Math.round(seedCustomers));
  const [mrr, setMrr] = React.useState(Math.round(seedMrr));

  return (
    <div className="flex flex-col gap-3 p-1">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Month</span>
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-8 w-36 tabular-nums" />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Customers</span>
        <Input type="number" inputMode="decimal" value={Number.isFinite(customers) ? customers : ""} onChange={(e) => setCustomers(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))} className="h-8 w-28 tabular-nums" />
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">MRR ($/mo)</span>
        <Input type="number" inputMode="decimal" value={Number.isFinite(mrr) ? mrr : ""} onChange={(e) => setMrr(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))} className="h-8 w-28 tabular-nums" />
      </label>
      <Button size="sm" className="mt-1" disabled={!month} onClick={() => onSave(month, customers, mrr)}>
        Save {month}
      </Button>
    </div>
  );
}
