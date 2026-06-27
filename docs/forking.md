# Forking & configuration

round.sh is designed to be forked. Almost everything a fork needs to change is
reachable from an in-app settings page, one central config, or a documented env
var — you should rarely need to hunt through source.

## The fast path

```bash
pnpm fork-setup
```

Interactive: prompts for display name, short name, bundle id, git author, and
GitHub repo. It writes a runtime override (`~/.round/branding.json`) **and**
patches the build-time files that can't read config at runtime (`package.json`
`name`, `electron-builder.yml` `appId`/`productName`). Re-run anytime.

For live tweaks (display name, tagline, logo), use **Settings → Branding** — no
rebuild needed.

## Configuration surface

### 1. Branding — `lib/branding.ts`

Single source of truth (`DEFAULT_BRANDING`), merged with `~/.round/branding.json`
at runtime via `getBranding()`. Consumed by the window title, page metadata,
generated workspace docs, and git commit author. Structural names (the `round`
CLI binary, the `.round/` config dir, `round.db`) are intentionally **not**
branding — they're stable framework identifiers and stay the same across forks.

### 2. API keys / connectors

Set in **Settings → Connectors** (persisted to `~/.round/keys.json`) or in
`.env.local`. See [.env.example](../.env.example) for the full list. Precedence:
real env var > `.env.local` > `~/.round/keys.json`.

### 3. Demo / seed data — `db/investors.seed.json`, `db/round-sources.seed.json`

The repo ships a generic public sample (well-known funds, public fields only).
The seed loaders prefer a git-ignored `db/*.local.json` override when present, so
you can keep your own real list locally without committing it. Re-seed with
`pnpm db:seed`.

### 4. Workspace scaffolding

Two distinct sources feed a new workspace (see `lib/workspace/scaffold.ts`):

- **Copied verbatim** from `assets/workspace-template/` — the bundled
  `.claude/skills` and `.claude/agents`. Edit these files directly to change the
  skill/agent suite every workspace ships with.
- **Generated from string templates** in `lib/workspace/templates.ts` — the
  `CLAUDE.md`, `README.md`, `company/profile.md`, and `.round/` config. Edit the
  template functions there (not the template dir) to change generated content.

### 5. Environment overrides (advanced)

| Var | Purpose | Default |
|---|---|---|
| `ROUND_HOME` | Base dir holding all workspaces | `./workspaces` |
| `ROUND_WORKSPACE` | Pin the active workspace | pointer file in `~/.round` |
| `ROUND_CONFIG_DIR` | App-level config (active-workspace/branding/keys) | `~/.round` |
| `ROUND_MIGRATIONS_DIR` / `ROUND_SEED_DIR` / `ROUND_TEMPLATE_DIR` | Asset locations (set by the desktop shell) | repo-relative |

## What stays private

Your real data (the workspace folder), `.env.local`, and `~/.round` are all
git-ignored — none of it is ever committed. When publishing a fork, rotate any
keys that were ever in your local `.env.local`.
