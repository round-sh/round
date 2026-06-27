"use client";

import * as React from "react";
import { Check, Loader2, Save } from "lucide-react";

import { Button } from "@/components/ui/button";

import { saveVoiceGuide } from "./actions";

/**
 * Founder-owned voice & tone editor. The guide is injected verbatim into every X
 * draft prompt, so editing here directly changes how replies/posts sound. Plain
 * markdown — kept deliberately simple and legible.
 */
export function VoiceEditor({ initial, hasSaved }: { initial: string; hasSaved: boolean }) {
  const [content, setContent] = React.useState(initial);
  const [pending, start] = React.useTransition();
  const [saved, setSaved] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const dirty = content !== initial;

  const onSave = () =>
    start(async () => {
      setError(null);
      setSaved(false);
      const res = await saveVoiceGuide(content);
      if (!res.ok) setError(res.error ?? "Save failed.");
      else setSaved(true);
    });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-2">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-heading text-2xl font-normal text-foreground">Voice &amp; tone</h1>
        <p className="text-sm text-muted-foreground">
          How your drafted X replies and posts should sound. This guide is injected into every draft, so the agent
          writes like you — not like an AI. Include a few example tweets in your voice; that&rsquo;s what good looks
          like.
        </p>
      </header>

      <textarea
        value={content}
        onChange={(e) => {
          setContent(e.target.value);
          setSaved(false);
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
          <span className="text-xs text-muted-foreground">Starter template — edit and save to make it yours.</span>
        ) : null}
        {error ? <span className="text-xs text-rose-500">{error}</span> : null}
      </div>
    </div>
  );
}
