# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Instead, use GitHub's
private vulnerability reporting:

1. Go to the **Security** tab of this repository.
2. Click **Report a vulnerability** to open a private advisory.

We'll acknowledge the report, investigate, and coordinate a fix and disclosure
timeline with you.

## Scope & data model

round.sh is local-first: your fundraise data lives in a local SQLite database and
workspace folder on your own machine, and API keys live in `.env.local` or
`~/.round/keys.json`. None of these are committed to git (they're covered by
`.gitignore`). The most security-relevant areas are:

- The agent **proposal/approval** path (`lib/agent`) — agent actions must remain
  reviewable and never auto-apply.
- The connector clients (`lib/granola`, `lib/calcom`, `lib/twitter`, `lib/exa`,
  `lib/matcap`) and how keys are read/stored (`lib/integrations/keys.ts`).
- Anything that could cause workspace data or keys to leave the machine.

## If you're publishing a fork

Rotate any API key that was ever present in your local `.env.local` before making
a repository public — even though it's git-ignored, treat exposed keys as
compromised.
