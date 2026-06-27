"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Upload } from "lucide-react";

import { importInvestors } from "@/app/(app)/crm/investors/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * Paste-to-import investors. Accepts CSV with a `name` column (other columns —
 * type, hq, stage, check size, website, linkedin, x, tier, fit — mapped by
 * header) or a bare one-name-per-line list. Founder-direct: rows are added
 * immediately (the CLI `round investors import` is the proposal-queue path).
 */
export function ImportInvestorsButton() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<{ count: number; errors: string[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const onImport = () =>
    start(async () => {
      setError(null);
      setResult(null);
      const res = await importInvestors(text);
      if (!res.ok) {
        setError(res.error ?? "Import failed.");
        return;
      }
      setResult({ count: res.count, errors: res.errors });
      setText("");
      router.refresh();
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setResult(null);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 gap-1.5">
          <Upload className="size-3.5" /> Import
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import investors</DialogTitle>
          <DialogDescription>
            Paste a CSV with a <code>name</code> column (plus optional type, hq, stage, check size,
            website, linkedin, x, tier, fit), or just one investor name per line.
          </DialogDescription>
        </DialogHeader>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
          placeholder={"name,type,hq,stage,website\nAcme Capital,Fund,SF,Seed,https://acme.vc\nJane Angel\n"}
          className="w-full resize-y rounded-xl border bg-card p-3 font-mono text-[13px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        />

        {result ? (
          <p className="flex items-center gap-1.5 text-sm text-foreground">
            <Check className="size-4 text-primary" />
            Imported {result.count} investor{result.count === 1 ? "" : "s"}.
            {result.errors.length ? ` ${result.errors.length} row(s) skipped.` : ""}
          </p>
        ) : null}
        {error ? <p className="text-sm text-rose-500">{error}</p> : null}

        <DialogFooter>
          <Button onClick={onImport} disabled={pending || !text.trim()} className="gap-1.5">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
