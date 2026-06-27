/**
 * WRITE commands for the `round` CLI — record a PENDING proposal by default;
 * with `--yes` they create + apply in one step. Moved verbatim from
 * cli/commands.ts. RELATIVE imports throughout (tsx does not resolve the "@/"
 * alias at runtime); note the extra `../` since this file lives one level
 * deeper than the old cli/commands.ts.
 */
import { readFileSync } from "node:fs";

import { createProposal, applyProposal } from "../../lib/agent/proposals";
import { parseInvestorsImport } from "../../lib/crm/import";

import { num, out, str } from "./io";
import type { Flags } from "./io";
import type { Command } from "./registry";

/**
 * Record a proposal; with --yes, apply it immediately. Prints what happened.
 * Returns the process exit code.
 */
async function propose(
  flags: Flags,
  kind: string,
  summary: string,
  payload: unknown,
): Promise<number> {
  const id = createProposal({ kind, summary, payload });
  if (flags.yes) {
    await applyProposal(id);
    out(`Applied proposal #${id}: ${summary}`);
  } else {
    out(`Proposed #${id}: ${summary}`);
    out("Awaiting approval in the round.sh app (re-run with --yes to apply now).");
  }
  return 0;
}

/** Optional text flags shared by `investors add` and `investors update`. */
const INVESTOR_TEXT_FLAGS: ReadonlyArray<[flag: string, column: string]> = [
  ["contact", "contact"],
  ["hq", "hq"],
  ["check-size", "checkSize"],
  ["linkedin", "linkedin"],
  ["x", "xHandle"],
  ["website", "website"],
  ["fund-vintage", "fundVintage"],
  ["talking-points", "talkingPoints"],
];

function collectInvestorTextFlags(flags: Flags, into: Record<string, unknown>) {
  for (const [flag, column] of INVESTOR_TEXT_FLAGS) {
    if (str(flags[flag])) into[column] = str(flags[flag]);
  }
}

async function investorsAddCmd(flags: Flags): Promise<number> {
  const name = str(flags.name);
  if (!name) {
    process.stderr.write("investors add requires --name \"<name>\".\n");
    return 1;
  }
  const investor: Record<string, unknown> = { name };
  if (str(flags.tier)) investor.tier = str(flags.tier);
  if (str(flags.type)) investor.type = str(flags.type);
  if (num(flags.fit) != null) investor.fit = num(flags.fit);
  if (str(flags.status)) investor.status = str(flags.status);
  if (str(flags["next-action"])) investor.nextAction = str(flags["next-action"]);
  collectInvestorTextFlags(flags, investor);

  return propose(flags, "investors.add", `Add investor "${name}"`, { investor });
}

async function investorsImportCmd(positionals: string[], flags: Flags): Promise<number> {
  const file = positionals[2];
  if (!file) {
    process.stderr.write('investors import requires a file: round investors import <file.csv>\n');
    return 1;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    process.stderr.write(`Could not read ${file}\n`);
    return 1;
  }
  const { rows, errors } = parseInvestorsImport(text);
  for (const e of errors) out(e);
  if (!rows.length) {
    out("No investors found to import.");
    return 1;
  }
  for (const investor of rows) {
    const id = createProposal({
      kind: "investors.add",
      summary: `Add investor "${investor.name}"`,
      payload: { investor },
    });
    if (flags.yes) await applyProposal(id);
  }
  if (flags.yes) {
    out(`Imported ${rows.length} investor${rows.length === 1 ? "" : "s"}.`);
  } else {
    out(`Proposed ${rows.length} investor${rows.length === 1 ? "" : "s"} for import.`);
    out("Awaiting approval in the round.sh app (re-run with --yes to apply now).");
  }
  return 0;
}

async function investorsUpdateCmd(flags: Flags): Promise<number> {
  const id = num(flags.id);
  if (id == null) {
    process.stderr.write("investors update requires --id <n>.\n");
    return 1;
  }
  const patch: Record<string, unknown> = {};
  if (str(flags.status)) patch.status = str(flags.status);
  if (str(flags["next-action"])) patch.nextAction = str(flags["next-action"]);
  if (str(flags.tier)) patch.tier = str(flags.tier);
  if (num(flags.fit) != null) patch.fit = num(flags.fit);
  if (str(flags.notes)) patch.notes = str(flags.notes);
  if (str(flags["last-contact"])) patch.lastContactAt = str(flags["last-contact"]);
  collectInvestorTextFlags(flags, patch);

  if (Object.keys(patch).length === 0) {
    process.stderr.write("investors update needs at least one field (e.g. --status).\n");
    return 1;
  }
  const desc = Object.entries(patch)
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(", ");
  return propose(flags, "investors.update", `Update investor #${id} (${desc})`, { id, patch });
}

async function meetingCreateCmd(flags: Flags): Promise<number> {
  const investorId = num(flags.investor);
  const date = str(flags.date);
  if (investorId == null) {
    process.stderr.write("meeting create requires --investor <n>.\n");
    return 1;
  }
  const meeting: Record<string, unknown> = { investorId };
  if (date) meeting.date = date;
  if (str(flags.title)) meeting.title = str(flags.title);
  if (str(flags.stage)) meeting.stage = str(flags.stage);
  if (str(flags.summary)) meeting.summary = str(flags.summary);
  if (str(flags.attendees)) meeting.attendees = str(flags.attendees);
  // `--source gcal` (with --external-id) lets the agent log a Google Calendar
  // event through this path; the (source, externalId) index keeps it idempotent.
  if (str(flags.source)) meeting.source = str(flags.source);
  if (str(flags["external-id"])) meeting.externalId = str(flags["external-id"]);

  const label = str(flags.title) ?? (date ? `meeting on ${date}` : "meeting");
  const via = str(flags.source) && str(flags.source) !== "manual" ? ` (${str(flags.source)})` : "";
  return propose(
    flags,
    "meeting.create",
    `Log ${label} for investor #${investorId}${via}`,
    { meeting },
  );
}

async function emailLogCmd(flags: Flags): Promise<number> {
  const investorId = num(flags.investor);
  if (investorId == null) {
    process.stderr.write("email log requires --investor <n>.\n");
    return 1;
  }
  const email: Record<string, unknown> = { investorId, source: str(flags.source) ?? "gmail" };
  if (str(flags.subject)) email.subject = str(flags.subject);
  if (str(flags.snippet)) email.snippet = str(flags.snippet);
  if (str(flags.date)) email.date = str(flags.date);
  if (str(flags.direction)) email.direction = str(flags.direction);
  if (str(flags["external-id"])) email.externalId = str(flags["external-id"]);
  if (num(flags.contact) != null) email.contactId = num(flags.contact);

  const subject = str(flags.subject) ?? "email";
  const dir = str(flags.direction) === "outbound" ? "sent" : "logged";
  return propose(
    flags,
    "email.log",
    `Email ${dir}: "${subject}" for investor #${investorId}`,
    { email },
  );
}

async function tasksAddCmd(flags: Flags): Promise<number> {
  const text = str(flags.text);
  if (!text) {
    process.stderr.write("tasks add requires --text \"...\".\n");
    return 1;
  }
  const task: Record<string, unknown> = { text };
  if (num(flags.investor) != null) task.investorId = num(flags.investor);
  if (str(flags.due)) task.dueAt = str(flags.due);

  return propose(flags, "tasks.add", `Add task "${text}"`, { task });
}

async function tasksDoneCmd(flags: Flags): Promise<number> {
  const id = num(flags.id);
  if (id == null) {
    process.stderr.write("tasks done requires --id <n>.\n");
    return 1;
  }
  return propose(flags, "tasks.done", `Mark task #${id} done`, { id });
}

async function objectionsAddCmd(flags: Flags): Promise<number> {
  const text = str(flags.text);
  if (!text) {
    process.stderr.write("objections add requires --text \"...\".\n");
    return 1;
  }
  const investorId = num(flags.investor);
  const objection: Record<string, unknown> = { detail: text };
  if (investorId != null) objection.investorId = investorId;
  if (num(flags.meeting) != null) objection.meetingId = num(flags.meeting);
  if (str(flags.category)) objection.category = str(flags.category);

  const who = investorId != null ? ` (investor #${investorId})` : "";
  return propose(flags, "objections.add", `Record objection "${text}"${who}`, { objection });
}

async function outreachDraftCmd(flags: Flags): Promise<number> {
  const investorId = num(flags.investor);
  if (investorId == null) {
    process.stderr.write("outreach draft requires --investor <n>.\n");
    return 1;
  }
  const draft: Record<string, unknown> = { investorId };
  if (str(flags.kind)) draft.kind = str(flags.kind);
  if (str(flags.subject)) draft.subject = str(flags.subject);
  if (str(flags.body)) draft.body = str(flags.body);

  const kind = str(flags.kind) ?? "draft";
  return propose(
    flags,
    "outreach.draft",
    `Draft ${kind} for investor #${investorId}`,
    { draft },
  );
}

export const writeCommands: Command[] = [
  { key: "investors add", run: ({ flags }) => investorsAddCmd(flags) },
  { key: "investors import", run: ({ positionals, flags }) => investorsImportCmd(positionals, flags) },
  { key: "investors update", run: ({ flags }) => investorsUpdateCmd(flags) },
  { key: "meeting create", run: ({ flags }) => meetingCreateCmd(flags) },
  { key: "email log", run: ({ flags }) => emailLogCmd(flags) },
  { key: "tasks add", run: ({ flags }) => tasksAddCmd(flags) },
  { key: "tasks done", run: ({ flags }) => tasksDoneCmd(flags) },
  { key: "objections add", run: ({ flags }) => objectionsAddCmd(flags) },
  { key: "outreach draft", run: ({ flags }) => outreachDraftCmd(flags) },
];
