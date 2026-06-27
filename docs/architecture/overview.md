# Architecture overview

round.sh is local-first and agent-native. The whole system is four pieces around
one local database.

```
        ┌─────────────┐     ┌──────────────┐
        │  Next.js UI │     │  round CLI   │
        │ (app/(app)) │     │   (cli/)     │
        └──────┬──────┘     └──────┬───────┘
               │   server actions  │  commands
               ▼                   ▼
        ┌──────────────────────────────────┐
        │  lib/  — domain logic             │
        │  crm · round · agent · workspace  │
        │  integrations · ai · twitter      │
        └──────────────┬───────────────────┘
                       │  db Proxy (resolves active workspace)
                       ▼
        ┌──────────────────────────────────┐
        │  <workspace>/round.db  (SQLite)   │
        │  + company/ investors/ data-room/ │
        │  + .round/  (manifest, log)  + git│
        └──────────────────────────────────┘
```

## Workspaces

A **workspace** is a folder you own — `round.db` plus markdown (`company/`,
`investors/`, `data-room/`, `progress/`) and `.round/` internals. It's a git repo
so every change is recoverable. The app remembers the active workspace via a
pointer file in `~/.round/active-workspace.json`; `lib/workspace/paths.ts`
resolves it (overridable with `ROUND_WORKSPACE` / `ROUND_HOME`).

New workspaces are scaffolded by `lib/workspace/scaffold.ts` using
`lib/workspace/templates.ts`, then the schema is migrated and (optionally)
seeded.

## The database Proxy

`db/index.ts` exports a `db` Proxy that resolves the active workspace's
`round.db` on every access and lazily opens + migrates it. So UI server actions
and the CLI both call `db.select()…` without knowing which workspace is open —
switching workspaces just repoints the proxy. Schema lives in `db/schema.ts`
(Drizzle); migrations in `drizzle/`.

## The agent / proposal loop

The agent never writes to the database or files directly. A workspace's
`.claude/settings.json` installs a PreToolUse hook (`round hook pretooluse`) that
intercepts file edits and turns them into **proposals** in the `agentActions`
table. Structured writes (`investors.add`, `meeting.create`, …) go through the
proposal engine in `lib/agent/proposals/` the same way. You review them in
**Approvals** and apply — `propose → approve → apply → log`. The CLI mirrors
this: read commands print immediately; write commands propose unless you pass
`--yes`.

The proposal engine is a **registry of per-kind handlers** (`proposals/handlers/`):
each kind is one self-contained module — `{ kind, schema, apply, … }` — that the
registry assembles. The `queue` (lifecycle + dedupe) and `view` (serializable
approvals view) never switch on kind, so adding a proposal kind is one new
handler file, not an edit to a central dispatcher. Payloads are validated with
zod at apply time. The `round` CLI dispatches the same way (`cli/commands/` — a
per-area command registry behind `runCommand`).

## Integrations

Each integration (`lib/granola`, `lib/calcom`, `lib/twitter`, `lib/exa`,
`lib/matcap`) is a thin, key-gated client plus a sync that matches external data
to investors and files proposals. The Granola / Cal.com / MatCap syncs share one
generic runner (`lib/integrations/run-sync.ts`: fetch → match → dedupe →
propose); the AI features share one Anthropic call/parse helper
(`lib/ai/run.ts`). They're read-only against your accounts and never auto-apply.
`lib/integrations/status.ts` reports connector health for the Settings →
Connectors page.

## Why local-first

Your fundraise is sensitive. Keeping state in a local SQLite file you own (not a
SaaS backend) means the data never leaves your machine unless you connect a
service and approve what flows in. See
[perf-local-first.md](perf-local-first.md) for the performance implications.
