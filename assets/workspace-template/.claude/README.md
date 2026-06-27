# `.claude/` — the fundraise agent layer

This folder ships into every round.sh workspace. It gives a local Claude Code agent the **skills**
(slash-command workflows) and **subagents** (focused, read-only specialists) for running a raise as a
fundraising chief of staff.

> The operating contract — the `round` CLI, the **propose → approve → apply → log** loop, the directory
> map, and what's off-limits — lives in the workspace **`CLAUDE.md`**. This README is the catalog: what
> each skill and agent does, and how they wire together. When in doubt about permissions, `CLAUDE.md` wins.

## Skills vs. agents

- **Skills** (`skills/<name>/SKILL.md`) are workflows you invoke as `/name`. They run in the main
  conversation, orchestrate the work, and end by **proposing** `round` CLI changes for the founder to approve.
- **Agents** (`agents/<name>.md`) are subagents a skill (or the main agent) delegates to for one sharp,
  bounded job. All four are **read-only and adversarial/analytical** — they never write the CRM; they return
  findings or draft proposals the calling skill surfaces.

Everything is **proposal-only**: no skill or agent writes `round.db` directly or sends anything externally.

## Skills

**Strategy & daily ops**
- `/next-moves` — rank today's highest-leverage moves (overdue tasks, stale investors, dropped threads) in a one-minute read.
- `/path-to-close` — the command-center brief worked backward from the funded round. Delegates to `process-auditor` (current state) and `investor-researcher` (relationship paths).

**Meeting cycle**
- `/prep <investor>` — one-page pre-meeting brief: thesis fit, fresh signal, predicted objections + counters, the ask. Delegates to `investor-skeptic`.
- `/debrief` — turn a meeting note into structured state: objections, commitments, asks, follow-up draft, CRM updates.

**Outreach**
- `/outreach <investor>` — draft cold email / intro ask / forwardable blurb / follow-up, grounded in the investor's thesis and prior threads. Drafts only; the founder sends.

**Research (Exa, read-only)**
- `/discover-investors` — bulk-discover new investor targets from the public web and **propose them into the CRM** (Exa Websets → `round investors add`). The pipeline-builder.
- `/company-research`, `/people-research` — generic company / people lookups via Exa.
- `/web-search-advanced-research-paper` — academic / arXiv search.
- `/exa-lead-gen` — bulk **sales-lead** CSV (customers to sell to — not investors).

**Adversarial**
- `/red-team [pitch | <investor> | process]` — dispatcher to the three critic agents; merges findings into one dated report under `progress/`.

## Agents (read-only specialists)

| Agent | Job | Invoked by |
|---|---|---|
| `investor-researcher` | Deep research on one firm/partner → investor-MD profile + draft `round` proposals | `/prep`, `/outreach`, `/path-to-close`, pipeline enrichment |
| `investor-skeptic` | Simulate one investor's partner-meeting diligence → objection table (severity, honest answer, killer proof asset) | `/prep`, `/red-team <investor>` |
| `positioning-critic` | Attack the category narrative until it breaks, then report where | `/red-team pitch` |
| `process-auditor` | Audit the **operation** of the raise — coverage math, staleness, dropped balls | `/path-to-close`, `/red-team process` |

## Invocation map

```
/path-to-close ──> process-auditor + investor-researcher
/prep ──────────> investor-skeptic   (+ Task agent for fresh Exa signal)
/outreach ──────> investor-researcher (thesis + relationship grounding)
/red-team
  ├─ pitch ─────> positioning-critic
  ├─ <investor> > investor-skeptic
  ├─ process ───> process-auditor
  └─ (no arg) ──> all three, merged
```

## Optional: the belief-engine layer

A few skills reference `/observe` and `/stress-test`. Those belong to a **separate, optional**
belief-tracking layer that some users install globally — they are **not required** to run round.sh. If they
aren't present, skip those steps; nothing in the core workflow depends on them.

## Conventions for editing these files

- **Frontmatter:** every skill/agent needs `name` + a `description` that states *what* it does and *when* to
  use it (with natural trigger phrases). Agents add a least-privilege `tools` allowlist (read-only — no `Write`/`Edit`).
- **Proposal-only discipline** is load-bearing: skills end in `round ...` proposals, never `--yes`, never a
  direct `round.db` write. Keep it explicit in every file that touches state.
- **Progressive disclosure:** keep `SKILL.md` lean; push long templates/scripts into sibling files (see
  `exa-lead-gen/reference.md` + `exa-lead-gen/scripts/`).
