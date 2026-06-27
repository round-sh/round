"use client";

import * as React from "react";
import { Check, Loader2, Save } from "lucide-react";

import { Button } from "@/components/ui/button";

import { saveCompanyProfile } from "./actions";
import { useSaveAction } from "../use-save-action";

/**
 * Company profile editor. Plain markdown the founder owns — feeds product context
 * for drafting and marks the onboarding "Company profile" step done once the
 * One-liner section has content.
 */
export function CompanyEditor({ initial, hasSaved }: { initial: string; hasSaved: boolean }) {
  const [content, setContent] = React.useState(initial);
  const { pending, saved, error, run, clearSaved } = useSaveAction(saveCompanyProfile);

  const dirty = content !== initial;
  const onSave = () => run(content);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-2">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-heading text-2xl font-normal text-foreground">Company</h1>
        <p className="text-sm text-muted-foreground">
          Your one-liner, stage, sector, and raise. This grounds every drafted email and the agent&rsquo;s
          understanding of your fundraise. Fill in the One-liner to start.
        </p>
      </header>

      <textarea
        value={content}
        onChange={(e) => {
          setContent(e.target.value);
          clearSaved();
        }}
        spellCheck
        rows={24}
        className="w-full resize-y rounded-xl border bg-card p-4 font-mono text-[13px] leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      />

      <div className="flex items-center gap-3">
        <Button onClick={onSave} disabled={pending || !dirty} className="gap-1.5">
          {pending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : saved && !dirty ? (
            <Check className="size-4" />
          ) : (
            <Save className="size-4" />
          )}
          {saved && !dirty ? "Saved" : "Save"}
        </Button>
        {!hasSaved ? (
          <span className="text-xs text-muted-foreground">Starter template — fill it in and save.</span>
        ) : null}
        {error ? <span className="text-xs text-rose-500">{error}</span> : null}
      </div>
    </div>
  );
}
