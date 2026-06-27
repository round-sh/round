# Getting started

A founder's path from `git clone` to a working, personalized workspace.

## 1. Install

```bash
git clone <your-fork-url> && cd <repo>
pnpm install
```

Requires **Node 20+** and **pnpm 10+** (`pnpm --version`; this repo pins
`pnpm@10.10.0`). Better-sqlite3 and node-pty build native modules on install; on a
fresh machine that "just works" via pnpm's `onlyBuiltDependencies`.

> If `pnpm install` fails on a native module, install build tools and retry:
> macOS `xcode-select --install` · Debian/Ubuntu `sudo apt-get install -y build-essential python3` ·
> Windows install the "Desktop development with C++" workload. (If the code editor
> doesn't load later, run `node scripts/copy-monaco.mjs`.)

## 2. Run

```bash
pnpm dev          # http://localhost:3000
```

The app detects you have no workspace and sends you to **/welcome**. Enter a name
(e.g. "Acme Seed") and create it. This scaffolds a folder under `./workspaces/`
with your `round.db`, a `company/` profile, an `investors/` mirror, a `data-room/`,
a `CLAUDE.md` (so a local Claude Code agent already understands your raise), and a
git repo for undo.

> Tip: keep the optional "starter list of well-known funds" checkbox on if you
> want the app to feel populated while you learn it.

## 3. Connect your keys

Open **Settings → Connectors**. Each connector explains what it does and links to
where to get its key; paste the key inline. Start with:

- **Anthropic** (`ANTHROPIC_API_KEY`) — drafting, talking points, digests.
- **Exa** (`EXA_API_KEY`) — investor research and web signals.

Keys are stored in `~/.round/keys.json` (git-ignored) and applied immediately —
no restart. If you prefer files, put them in `.env.local` instead (see
[.env.example](.env.example)). For headless/CLI use, real env vars and `.env.local`
always win over the in-app store.

## 4. Fill in your raise

Follow the header **setup checklist** (rocket icon, top-right). It tracks:

1. **Company profile** — Settings → Company (one-liner, stage, sector).
2. **Round details / use of funds / founders** — the **Round** section, so the
   cap table and growth model render with your numbers.
3. **Add your investors** — the **Import** button on the investors page accepts a
   pasted CSV (with a `name` column, plus optional type/hq/stage/check size/
   website/x/tier/fit) or one name per line. From a terminal:
   ```bash
   pnpm round investors import my-targets.csv --yes
   ```

The checklist ticks each step off automatically as you complete it, and collapses
to a check at 100%.

## 5. Run the agent

The agent is **[Claude Code](https://claude.com/claude-code)** (Anthropic's CLI
coding agent) running inside your workspace folder — a separate tool with its own
Anthropic sign-in, *not* the app's `ANTHROPIC_API_KEY`. Install it, then in a
workspace terminal (or the in-app terminal) run `claude`. It reads `CLAUDE.md`,
proposes changes (enrichment, outreach drafts, meeting logs), and they land in
**Approvals** for you to review — it never writes silently.

> The workspace ships a `.claude/settings.json` that installs a `round hook
> pretooluse` hook, so when the agent tries to edit a file you'll see it **captured
> for approval** (it may report the edit as "denied" — that's by design: the change
> is queued in **Approvals**, not lost). The whole app works fine without the agent
> if you'd rather drive it yourself.

Trigger an enrichment from an investor's sheet, or sync meetings:

```bash
pnpm round granola sync --since 14d   # dry-run; add --yes to apply
pnpm round status                     # round model + pipeline summary
```

## Next

- Rebrand your fork: see [docs/forking.md](docs/forking.md).
- How it all fits together: [docs/architecture/overview.md](docs/architecture/overview.md).
