"use client";

import * as React from "react";

/**
 * Shared save-state scaffold for the settings editors (branding, company) —
 * pending/saved/error transitions around a `{ ok, error }` server action, so
 * each editor only owns its form state and markup, not the boilerplate.
 */
export function useSaveAction<T>(save: (value: T) => Promise<{ ok: boolean; error?: string }>) {
  const [pending, start] = React.useTransition();
  const [saved, setSaved] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = (value: T) =>
    start(async () => {
      setError(null);
      setSaved(false);
      const res = await save(value);
      if (!res.ok) setError(res.error ?? "Save failed.");
      else setSaved(true);
    });

  return { pending, saved, error, run, clearSaved: () => setSaved(false) };
}
