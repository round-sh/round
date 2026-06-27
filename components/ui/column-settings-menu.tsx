"use client";

import * as React from "react";
import { Columns3 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ColumnSettingsItem {
  id: string;
  label: string;
  /** Always-visible columns render checked + disabled (e.g. the rank/checkbox). */
  locked?: boolean;
}

export interface ColumnSettingsMenuProps {
  columns: ColumnSettingsItem[]; // in display order
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onReset: () => void;
  trigger?: React.ReactNode;
  align?: "start" | "end";
}

/**
 * The "Columns" dropdown shared by every data table: a visibility checkbox per
 * column plus a reset. `onSelect`'s `preventDefault` keeps the menu open so the
 * user can toggle several columns in one pass.
 */
export function ColumnSettingsMenu({
  columns,
  hidden,
  onToggle,
  onReset,
  trigger,
  align = "end",
}: ColumnSettingsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button size="sm" variant="outline" className="h-7 gap-1.5">
            <Columns3 className="size-3.5" /> Columns
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-44">
        <DropdownMenuLabel>Columns</DropdownMenuLabel>
        {columns.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={c.locked ? true : !hidden.has(c.id)}
            disabled={c.locked}
            onSelect={(e) => {
              e.preventDefault();
              if (!c.locked) onToggle(c.id);
            }}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onReset}>Reset columns</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
