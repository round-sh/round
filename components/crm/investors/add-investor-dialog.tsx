"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

import { INVESTOR_TYPES } from "@/lib/crm/investor-types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogReveal,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type AddInvestorInput = {
  name: string;
  website?: string;
  linkedin?: string;
  xHandle?: string;
  type?: string;
  tier?: string;
  checkSize?: string;
};

type FormState = {
  name: string;
  website: string;
  linkedin: string;
  xHandle: string;
  type: string;
  tier: string;
  checkSize: string;
};

const EMPTY: FormState = {
  name: "",
  website: "",
  linkedin: "",
  xHandle: "",
  type: "Fund",
  tier: "none",
  checkSize: "",
};

const TYPE_OPTIONS = INVESTOR_TYPES;

/**
 * Minimal capture — a name is enough; everything else is the agent's job.
 * The name field is the hero; the rest collapses into one muted "optional"
 * block the agent can fill in. "Add & enrich" is the signature path: create
 * the row, then hand straight off to the enrichment stepper.
 */
export function AddInvestorDialog({
  open,
  canEnrich,
  busy,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  canEnrich: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: AddInvestorInput, enrich: boolean) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY);
  // Show the Check morph while an enrich-submit is in flight. We set it on click
  // and clear it the moment the parent's `busy` drops without the dialog having
  // closed — i.e. the write failed — using React's adjust-state-on-prop-change
  // pattern (a guarded setState in render, not an effect).
  const [submitting, setSubmitting] = useState(false);
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (!busy && submitting) setSubmitting(false);
  }

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const canSubmit = form.name.trim().length > 0 && !busy;

  function submit(enrich: boolean) {
    if (!form.name.trim() || busy) return;
    if (enrich) setSubmitting(true);
    onSubmit(
      {
        name: form.name.trim(),
        website: form.website.trim() || undefined,
        linkedin: form.linkedin.trim() || undefined,
        xHandle: form.xHandle.trim() || undefined,
        type: form.type,
        tier: form.tier === "none" ? undefined : form.tier,
        checkSize: form.checkSize.trim() || undefined,
      },
      enrich,
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setForm(EMPTY);
          setSubmitting(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md" stagger>
        <DialogReveal>
          <DialogHeader>
            <DialogTitle>Add investor</DialogTitle>
            <DialogDescription>
              Just the name is enough — Claude researches the rest.
            </DialogDescription>
          </DialogHeader>
        </DialogReveal>

        <DialogReveal className="flex flex-col gap-1.5">
          <Input
            autoFocus
            value={form.name}
            onChange={(e) => setField("name", e.target.value)}
            placeholder="Acme Ventures"
            aria-label="Investor name"
            className="h-11 text-base"
            onKeyDown={(e) => {
              if ((e.key === "Enter" || (e.metaKey && e.key === "Enter")) && canSubmit) {
                e.preventDefault();
                submit(canEnrich);
              }
            }}
          />
          <p className="px-0.5 text-xs text-muted-foreground">
            The agent fills the rest.
          </p>
        </DialogReveal>

        <DialogReveal>
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Optional — or let the agent fill it in.
            </p>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-muted-foreground">Website</span>
              <Input
                value={form.website}
                onChange={(e) => setField("website", e.target.value)}
                placeholder="https://acme.vc"
                inputMode="url"
              />
            </label>
            <div className="flex gap-3">
              <label className="flex flex-[3] flex-col gap-1 text-sm">
                <span className="text-xs text-muted-foreground">LinkedIn</span>
                <Input
                  value={form.linkedin}
                  onChange={(e) => setField("linkedin", e.target.value)}
                  placeholder="https://linkedin.com/company/acme-vc"
                  inputMode="url"
                />
              </label>
              <label className="flex flex-[2] flex-col gap-1 text-sm">
                <span className="text-xs text-muted-foreground">X</span>
                <Input
                  value={form.xHandle}
                  onChange={(e) => setField("xHandle", e.target.value)}
                  placeholder="@acmevc"
                />
              </label>
            </div>
            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs text-muted-foreground">Type</span>
                <Select value={form.type} onValueChange={(v) => setField("type", v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPE_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs text-muted-foreground">Tier</span>
                <Select value={form.tier} onValueChange={(v) => setField("tier", v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">—</SelectItem>
                    {["A", "B", "C"].map((t) => (
                      <SelectItem key={t} value={t}>
                        Tier {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs text-muted-foreground">Check size</span>
                <Input
                  value={form.checkSize}
                  onChange={(e) => setField("checkSize", e.target.value)}
                  placeholder="$25k–$100k"
                />
              </label>
            </div>
          </div>
        </DialogReveal>

        <DialogReveal>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={busy || !form.name.trim()}
              onClick={() => submit(false)}
            >
              Add manually
            </Button>
            <Button
              disabled={busy || !form.name.trim() || !canEnrich}
              success={submitting}
              title={
                canEnrich
                  ? undefined
                  : "Set EXA_API_KEY in .env.local to enable enrichment"
              }
              onClick={() => submit(true)}
              className="gap-1.5"
            >
              <Sparkles className="size-3.5" /> Add & enrich
            </Button>
          </DialogFooter>
        </DialogReveal>
      </DialogContent>
    </Dialog>
  );
}
