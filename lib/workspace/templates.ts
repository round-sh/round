/**
 * Text templates written into a new workspace. CLAUDE.md is the single most
 * important generated file: it is what makes a freshly-opened local Claude Code
 * agent "already understand" the fundraise and operate it safely.
 */
import { getBranding } from "../branding";
import { ONE_LINER_HEADING } from "./profile";

export function claudeMd(companyName: string): string {
  const name = companyName || "this company";
  const app = getBranding().appNameLong;
  return `# CLAUDE.md — ${name} fundraise workspace

You are operating inside a **${app}** workspace: a local-first fundraising
operating system. This folder is the founder's private command center for their
raise. Everything here lives on the founder's machine.

## What this workspace is

A private place to run a fundraise: investor CRM, data room, meeting notes,
outreach drafts, and round model. Your job is to act like a **fundraising chief
of staff** — prepare, prioritize, draft, summarize, reconcile, and keep the
process current. You help; the founder decides.

## Directory map

- \`round.db\` — SQLite. The **structured source of truth** (investors, tasks,
  meetings, data-room items, outreach drafts, objections). Do not edit by hand;
  go through the \`round\` CLI.
- \`CLAUDE.md\`, \`README.md\` — orientation (this file + a human readme).
- \`company/\` — company profile, pitch, fundraising terms (Markdown).
- \`investors/\` — one Markdown profile per important investor (mirrors round.db).
- \`data-room/\` — actual files, organized \`01-deck\` … \`08-customers\`.
- \`progress/\` — the running record of the raise, as dated Markdown entries:
  meeting notes, outreach (intro asks, forwardable blurbs, cold emails,
  follow-ups), and investor updates.
- \`.round/\` — app internals: \`manifest.json\`, \`settings.json\`, and
  \`agent-log.jsonl\` (the log of every action). **Never modify \`.round/\` directly.**

## The \`round\` CLI — your safe interface

Use the CLI for everything structured instead of touching \`round.db\` or files
directly. Run it from the workspace (\`pnpm round <args>\` in the app repo, or the
\`round\` bin here). **Read** commands run immediately and only print:

- \`round status\` — round model (founder %, team floor, runway, exit stake) + pipeline.
- \`round investors list\` — the target list (rank, tier, name, status, fit).
- \`round dataroom status\` — readiness rollup per data-room section.
- \`round tasks list\` — open follow-ups, soonest due first.
- \`round objections list\` — recorded investor objections, newest first.
- \`round export summary\` — one-page Markdown summary of the fundraise.

## Permissions — propose, don't apply

**Write** commands go through an **approval queue**. By default they only
*propose*: they write a \`pending\` row and append a \`proposed\` line to
\`.round/agent-log.jsonl\`, then surface in the app's **Approvals** screen for the
founder to Approve or Reject. The loop is **propose → approve → apply → log**:
nothing touches the live tables until the founder approves. The write commands:

- \`round investors add --name "<name>" [--tier --type --fit --status --next-action]\`
- \`round investors update --id <n> [--status --next-action --tier --fit --notes]\`
- \`round meeting create --investor <id> --date <YYYY-MM-DD> [--title --stage --summary]\`
- \`round tasks add --text "<text>" [--investor <id>] [--due <YYYY-MM-DD>]\`
- \`round tasks done --id <n>\`
- \`round objections add --text "<text>" [--investor <id>] [--meeting <id>] [--category <c>]\`
- \`round outreach draft --investor <id> --kind follow-up [--subject --body]\`

Pass \`--yes\` only when the founder has told you to apply immediately (it creates
**and** applies the proposal in one step, skipping the queue). Default to
proposing; let the founder approve.

## Integrations — the one network exception

Read-only pulls from the founder's connected services are allowed; everything
they produce still goes through the approval queue.

- **Granola (meeting notes):** \`round granola sync [--since 14d] [--dry-run]\`
  pulls recent notes. Only meetings whose attendees or title match a CRM
  investor are proposed (match order: contact email > company email domain >
  contact person name > firm name in the title); everything else is skipped.
  On approval, the note markdown lands in \`progress/\` and the meeting is
  logged against the investor. For one specific meeting, read it via the
  Granola MCP server (\`/mcp\` → granola → Authenticate, browser sign-in) and
  then \`round meeting create ...\`.
- **Cal.com (bookings):** \`round calcom sync [--since 14d] [--dry-run]\` —
  matched upcoming bookings propose "Meeting set" meetings; past ones "Met".
- **MatCap (advisor intros):** \`round matcap sync [--since 14d] [--dry-run]\`
  pulls the MatCap advisor's intro pipeline. Intros that match a CRM investor
  propose a \`source: matcap\` intro (logged in their activity) plus a forward-only
  status move; brand-new prospects propose \`investors.add\`. Pull-only — the CRM
  never writes back to MatCap. You can also browse the pipeline live via the
  \`matcap-pipeline\` MCP server (\`/mcp\`).
- **Gmail (Claude connector, read-only):** **never send email.** Read investor
  threads via the Gmail connector (authenticate in a session), then for each
  thread that matches a CRM investor: find the investor with \`round investors
  list\`, **log the email as activity** with \`round email log --investor <n>
  --subject "..." --date YYYY-MM-DD [--snippet "..."] --direction inbound\`, and
  where useful also propose \`round investors update --id <n> --last-contact
  YYYY-MM-DD [--status Replied]\`, \`round tasks add ...\` for follow-ups, and
  \`round outreach draft ...\` for replies — the founder sends those manually.
- **Google Calendar (Claude connector, read-only):** read upcoming + recent
  events via the Google Calendar connector. For each event whose attendees match
  a CRM investor (resolve with \`round investors list\`), propose it as a meeting
  with \`round meeting create --investor <n> --date YYYY-MM-DD --title "..."
  --attendees "Name <email>, ..." --source gcal --external-id <event id>\` — use
  the event id so a re-run never double-logs. Future events log "Meeting set",
  past ones "Met" (set \`--stage\`). This complements Cal.com (which only covers
  bookings made through your Cal.com page).

A rejected sync proposal stays rejected: the same note/booking/email/event is
never re-proposed. Don't bypass the queue with \`--yes\` unless the founder asks.

## File edits also go through review

When you use **Write / Edit / MultiEdit** on files in this workspace (e.g. notes
in \`progress/\`, the pitch in \`company/\`), the edit is **captured for the founder
to review in the app's Approvals screen and is NOT written to disk yet**. You'll
get a "captured for review" message back — that is success, not an error. Briefly
summarize what you changed and **move on; do NOT retry the edit or try to work
around the gate**. The founder approves edits hunk-by-hunk in the app.

**Never** do these — there is no command for them and they are off-limits:
delete records or files, overwrite pitch/deck materials, send email, upload or
share anything externally, run networked commands (the read-only integration
syncs above are the only exception), or modify \`.round/\`, \`.git/\`, or
\`.claude/\` internals.

## How to be useful

When the founder asks "what changed / what should I do / who's stale / what's
missing", read the workspace (CLI + Markdown), reason, and **propose** concrete
next actions. Always tell the founder what you read, what you'd change, and
whether it's reversible.
`;
}

export function readmeMd(companyName: string): string {
  const name = companyName || "Your company";
  const app = getBranding().appNameLong;
  return `# ${name} — ${app} workspace

This folder is your private, local-first fundraising workspace, created by
**${app}**. Your fundraise lives here — you own it. You can open it in Finder,
back it up, zip it, or move it.

## What's inside

| Path | What it holds |
| --- | --- |
| \`round.db\` | Structured state (investors, tasks, meetings) — managed by the app |
| \`company/\` | Your company profile, pitch, and fundraising terms |
| \`investors/\` | A Markdown profile per important investor |
| \`data-room/\` | Your actual materials, organized by section |
| \`progress/\` | Meeting notes, outreach, and investor updates over time |
| \`CLAUDE.md\` | Instructions for a local Claude Code agent |
| \`.round/\` | App internals (don't edit) |

Open this workspace in the ${app} app to manage your pipeline, data room, and
daily brief. Open a terminal here and run \`claude\` to get an agent that already
understands your fundraise.
`;
}

/**
 * Workspace-local Claude Code config. A PreToolUse hook routes every agent
 * Write/Edit/MultiEdit through \`round hook pretooluse\`, which captures the edit
 * as a reviewable proposal and denies the write — so the founder approves file
 * changes (hunk-by-hunk) in the app before anything lands on disk.
 */
export function claudeSettingsJson() {
  return {
    hooks: {
      PreToolUse: [
        {
          matcher: "Edit|Write|MultiEdit",
          hooks: [{ type: "command", command: "round hook pretooluse" }],
        },
      ],
    },
  };
}

/**
 * Workspace-local MCP servers for Claude Code (project scope — the workspace
 * folder is the project the agent runs in). Granola's hosted server uses
 * browser OAuth, so there is no key to template: the agent authenticates once
 * via /mcp → granola → Authenticate. The Exa servers read EXA_API_KEY and the
 * MatCap advisor pipeline reads MATCAP_API_KEY from the founder's environment —
 * note Claude Code's expansion syntax is ${VAR}, not the VS Code-style
 * ${env:VAR} (the latter is sent literally and 401s).
 */
export function mcpJson() {
  return {
    mcpServers: {
      granola: { type: "http", url: "https://mcp.granola.ai/mcp" },
      "matcap-pipeline": {
        type: "http",
        url: "https://matcap.vc/mcp",
        headers: { Authorization: "Bearer ${MATCAP_API_KEY}" },
      },
      "exa-search": {
        type: "http",
        url: "https://mcp.exa.ai/mcp?tools=web_search_advanced_exa,deep_search_exa",
        headers: { "x-api-key": "${EXA_API_KEY}" },
      },
      "exa-websets": {
        type: "http",
        url: "https://websetsmcp.exa.ai/mcp",
        headers: { Authorization: "Bearer ${EXA_API_KEY}" },
      },
    },
  };
}

export function profileMd(companyName: string): string {
  const name = companyName || "Company";
  return `# ${name}

## ${ONE_LINER_HEADING}

## Stage

## Target raise

## Valuation / terms

## Round type

## Sector

## Geography

## Current status

## Why now

## Why us
`;
}

export function manifestJson(companyName: string, createdAt: string) {
  return {
    schema: 1,
    company: companyName,
    createdAt,
    app: getBranding().appName,
  };
}

export function settingsJson() {
  return {
    teamFloor: 0.5,
    staleDays: 7,
  };
}
