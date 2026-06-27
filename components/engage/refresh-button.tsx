"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";

import { runSync, type SyncResult } from "@/app/(app)/engage/actions";

/**
 * On-demand feed pull. The desktop build auto-syncs on a cadence, but in the
 * browser (and during `pnpm dev`) this button is the only way to refresh — it
 * runs the same `syncTwitter()` the CLI does, then revalidates the page. A
 * one-line result confirms what came back (or why it couldn't run).
 */
export function RefreshButton() {
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<SyncResult | null>(null);

  const refresh = () => {
    setResult(null);
    start(async () => {
      setResult(await runSync());
    });
  };

  const status = result
    ? result.ok
      ? result.scanned
        ? `Pulled ${result.scanned} ${result.scanned === 1 ? "post" : "posts"}`
        : "Up to date"
      : result.error
    : null;

  return (
    <div className="flex items-center gap-2">
      {status ? (
        <span className={`text-xs ${result?.ok ? "text-muted-foreground" : "text-destructive"}`}>{status}</span>
      ) : null}
      <Button variant="outline" size="sm" className="gap-1.5" disabled={pending} onClick={refresh}>
        <RefreshCw className={`size-3.5 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Pulling…" : "Refresh"}
      </Button>
    </div>
  );
}
