# Contributing

Thanks for your interest in round.sh. This is an early-stage, local-first app —
contributions that keep it simple, private-by-default, and pleasant to use are
very welcome.

## Setup

```bash
pnpm install
pnpm dev
```

See [GETTING_STARTED.md](GETTING_STARTED.md) for first-run details.

## Before you open a PR

```bash
pnpm test     # Vitest — unit + the legacy golden suites
pnpm lint     # eslint
npx tsc --noEmit -p tsconfig.json   # typecheck
```

All three should be clean. Add tests for new logic (Vitest specs are `*.spec.ts`;
the older assert-based golden suites are `*.test.ts` and run via the wrapper in
`test/legacy-suites.spec.ts`).

## Conventions

- **Privacy first.** Never commit real fundraising data, keys, or personal
  identifiers. Real data lives in git-ignored workspace folders and `~/.round`;
  the public seed (`db/investors.seed.json`) is generic, public-only fields.
- **Agent writes go through the proposal queue** — don't add code paths that let
  the agent mutate the DB or files without review.
- **CLI / tsx import rule:** any module reachable from `cli/round.ts`,
  `cli/commands.ts`, or a `tsx` script must use **relative imports**, not the
  `@/` alias (tsx doesn't resolve the tsconfig path alias). The `@/` alias is
  fine in Next-only files.
- **Branding** is centralized in `lib/branding.ts` — don't hardcode the product
  name in new code; read `getBranding()` (or accept it as a prop).
- **Design:** Inter + Cal Sans; `font-heading` is the 400-weight Cal Sans cut —
  never stack `font-medium`/`font-semibold` on it. Sentence-case UI labels.
- Match the comment density and idiom of the surrounding code.

## Commits & PRs

Keep PRs focused. Describe what changed and why, and note any new env var or
configuration surface so it can be documented in [docs/forking.md](docs/forking.md).
