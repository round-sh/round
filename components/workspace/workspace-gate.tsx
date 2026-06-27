"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FolderOpen, Loader2, Plus } from "lucide-react";

import {
  createNamedWorkspace,
  openWorkspace,
} from "@/lib/workspace/actions";
import type { WorkspaceCard } from "@/lib/workspace/paths";
import { RoundWordmark } from "@/components/round-wordmark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Native folder picker bridge exposed by the Electron preload (optional). */
type RoundBridge = {
  pickFolder?: (opts?: { create?: boolean }) => Promise<string | null>;
};
function bridge(): RoundBridge | undefined {
  return (globalThis as unknown as { round?: RoundBridge }).round;
}

export function WorkspaceGate({ workspaces = [] }: { workspaces?: WorkspaceCard[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [seedDemo, setSeedDemo] = useState(false);
  const [advPath, setAdvPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const hasNativePicker = typeof bridge()?.pickFolder === "function";
  const hasWorkspaces = workspaces.length > 0;

  function run(fn: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });
  }

  const create = () => {
    if (!name.trim()) return;
    run(() => createNamedWorkspace({ name, seedDemo }));
  };

  async function chooseAndOpen() {
    const picked = await bridge()?.pickFolder?.({ create: false });
    if (picked) run(() => openWorkspace({ path: picked }));
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg rounded-xl border bg-card p-8 shadow-sm">
        <div className="flex flex-col gap-1">
          <RoundWordmark className="h-8 w-auto self-start text-foreground" />
          <h1 className="text-xl font-semibold tracking-tight">
            {hasWorkspaces ? "Open a fundraise" : "Start your fundraise"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Each fundraise is a private folder on your computer — you own it, can
            back it up, and keep sensitive files local.
          </p>
        </div>

        {/* Existing fundraises — the vault switcher. */}
        {hasWorkspaces && (
          <ul className="mt-6 flex flex-col gap-2">
            {workspaces.map((w) => (
              <li key={w.path}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => openWorkspace({ path: w.path }))}
                  className="group flex w-full items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:border-foreground/30 disabled:opacity-60"
                >
                  <span className="flex flex-col">
                    <span className="text-sm font-medium text-foreground">{w.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{w.path}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Create a new fundraise — the primary action. Just a name. */}
        <div className="mt-6 flex flex-col gap-3">
          {hasWorkspaces && (
            <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
              <span className="h-px flex-1 bg-border" /> or start a new one
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name your fundraise</span>
            <div className="flex gap-2">
              <Input
                autoFocus
                placeholder="Acme Seed"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") create();
                }}
              />
              <Button onClick={create} disabled={pending || !name.trim()}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Create
              </Button>
            </div>
          </label>

          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={seedDemo}
              onChange={(e) => setSeedDemo(e.target.checked)}
            />
            Load demo investors to explore the app
          </label>

          {error && (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        {/* Advanced — open a workspace stored somewhere else. */}
        <details className="mt-6 text-sm">
          <summary className="cursor-pointer text-muted-foreground underline-offset-2 hover:underline">
            Open a workspace from another location
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <div className="flex gap-2">
              <Input
                placeholder={hasNativePicker ? "Choose a folder…" : "/Users/you/Documents/Acme Round"}
                value={advPath}
                onChange={(e) => setAdvPath(e.target.value)}
                readOnly={hasNativePicker}
              />
              {hasNativePicker ? (
                <Button type="button" variant="outline" onClick={chooseAndOpen}>
                  <FolderOpen className="size-4" /> Browse…
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending || !advPath.trim()}
                  onClick={() => run(() => openWorkspace({ path: advPath }))}
                >
                  <FolderOpen className="size-4" /> Open
                </Button>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              Point at a folder that already contains a <code>round.db</code>.
            </span>
          </div>
        </details>
      </div>
    </div>
  );
}
