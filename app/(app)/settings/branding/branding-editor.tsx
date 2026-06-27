"use client";

import * as React from "react";
import { Check, Loader2, Save } from "lucide-react";

import type { Branding } from "@/lib/branding";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { type BrandingPatch, saveBranding } from "./actions";
import { useSaveAction } from "../use-save-action";

/**
 * Settings → Branding editor. Edits the runtime-overridable fields; build-time
 * identity (short name, installer name, bundle id) is read-only here and changed
 * via `pnpm fork-setup`.
 */
export function BrandingEditor({ initial }: { initial: Branding }) {
  const [form, setForm] = React.useState<BrandingPatch>({
    appNameLong: initial.appNameLong,
    tagline: initial.tagline,
    gitAuthorName: initial.gitAuthorName,
    gitAuthorEmail: initial.gitAuthorEmail,
    githubRepo: initial.githubRepo,
    logo: initial.logo,
  });
  const { pending, saved, error, run, clearSaved } = useSaveAction(saveBranding);

  const set = <K extends keyof BrandingPatch>(key: K, value: BrandingPatch[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    clearSaved();
  };

  const dirty =
    form.appNameLong !== initial.appNameLong ||
    form.tagline !== initial.tagline ||
    form.gitAuthorName !== initial.gitAuthorName ||
    form.gitAuthorEmail !== initial.gitAuthorEmail ||
    form.githubRepo !== initial.githubRepo ||
    (form.logo ?? "") !== (initial.logo ?? "");

  const onSave = () => run(form);

  const field = (label: string, key: keyof BrandingPatch, placeholder?: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-normal text-foreground">{label}</span>
      <Input
        value={(form[key] as string | null) ?? ""}
        placeholder={placeholder}
        onChange={(e) => set(key, e.target.value)}
      />
    </label>
  );

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 py-2">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-heading text-2xl font-normal text-foreground">Branding</h1>
        <p className="text-sm text-muted-foreground">
          Make this fork your own. These apply live to the window title, page metadata, generated
          workspace docs, and commit author. Build-time identity (installer name, bundle id) changes
          via <code className="rounded bg-muted px-1 py-0.5 text-xs">pnpm fork-setup</code>.
        </p>
      </header>

      <div className="flex flex-col gap-4">
        {field("Display name", "appNameLong", "round.sh")}
        {field("Tagline", "tagline")}
        {field("Logo URL or path", "logo", "(blank → built-in mark)")}
        {field("Git author name", "gitAuthorName")}
        {field("Git author email", "gitAuthorEmail")}
        {field("GitHub repo (org/repo)", "githubRepo")}
      </div>

      <div className="rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Build-time (run `pnpm fork-setup`):</span>{" "}
        short name <code>{initial.appName}</code>, installer <code>{initial.productName}</code>, bundle id{" "}
        <code>{initial.bundleId}</code>.
      </div>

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
        {error ? <span className="text-xs text-rose-500">{error}</span> : null}
      </div>
    </div>
  );
}
