/**
 * `round hook pretooluse` — the before-write gate.
 *
 * Configured as a Claude Code PreToolUse hook (matcher Edit|Write|MultiEdit) in
 * the workspace's `.claude/settings.json`. Claude Code pipes the pending tool
 * call as JSON on stdin; we compute the FULL proposed file content, record it as
 * a `files.patch` proposal for the founder to review hunk-by-hunk in the app, and
 * DENY the tool so nothing is written. The deny reason is fed back to the agent.
 *
 * Contract (verify against a live `claude` run): stdin carries `tool_name` and
 * `tool_input`; a `permissionDecision: "deny"` on stdout blocks the write and
 * surfaces `permissionDecisionReason` to the model. We always exit 0 with a
 * well-formed decision so a hook hiccup never hard-blocks the session.
 *
 * RELATIVE imports only (tsx doesn't resolve the "@/" alias under cli/).
 */
import { readFileSync } from "node:fs";

import { computeHunks } from "../lib/agent/patch";
import { createProposal } from "../lib/agent/proposals";
import { looksBinary, relFromAbs } from "../lib/workspace/file-io";
import { isProtected } from "../lib/workspace/safe-path";

/** Largest file we'll capture as a reviewable patch (keeps the SQLite payload sane). */
const MAX_PATCH_BYTES = 2 * 1024 * 1024;

type EditOp = { old_string?: string; new_string?: string; replace_all?: boolean };
type HookInput = {
  tool_name?: string;
  tool_input?: {
    file_path?: string;
    content?: string; // Write
    old_string?: string; // Edit
    new_string?: string; // Edit
    replace_all?: boolean; // Edit
    edits?: EditOp[]; // MultiEdit
  };
};

/** PreToolUse permission decision, emitted on stdout. */
function emit(decision: "allow" | "deny", reason?: string): number {
  const out: Record<string, unknown> = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision,
      ...(reason ? { permissionDecisionReason: reason } : {}),
    },
  };
  process.stdout.write(`${JSON.stringify(out)}\n`);
  return 0;
}

/** Read all of stdin as a UTF-8 string. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Apply one Edit (first occurrence, or all when replace_all) — null if not found. */
function applyEdit(content: string, op: EditOp): string | null {
  const oldStr = op.old_string ?? "";
  const newStr = op.new_string ?? "";
  if (oldStr === "") return null; // edits need an anchor; new files come via Write
  if (!content.includes(oldStr)) return null;
  if (op.replace_all) return content.split(oldStr).join(newStr);
  const idx = content.indexOf(oldStr);
  return content.slice(0, idx) + newStr + content.slice(idx + oldStr.length);
}

/**
 * Compute the full proposed file content for the captured tool call, or an error
 * string explaining why it can't be captured (which becomes a deny reason).
 */
function computeProposed(
  toolName: string,
  input: NonNullable<HookInput["tool_input"]>,
  base: string,
  rel: string,
): { content: string } | { error: string } {
  if (toolName === "Write") {
    return { content: typeof input.content === "string" ? input.content : "" };
  }
  if (toolName === "Edit") {
    const next = applyEdit(base, {
      old_string: input.old_string,
      new_string: input.new_string,
      replace_all: input.replace_all,
    });
    if (next == null) {
      return { error: `Couldn't find the text to edit in ${rel} — re-read the file before editing.` };
    }
    return { content: next };
  }
  if (toolName === "MultiEdit") {
    let running = base;
    for (const op of input.edits ?? []) {
      const next = applyEdit(running, op);
      if (next == null) {
        return { error: `One of the edits to ${rel} didn't match — re-read the file before editing.` };
      }
      running = next;
    }
    return { content: running };
  }
  return { error: `Unsupported tool: ${toolName}` };
}

/**
 * Entry point for `round hook pretooluse`. `root` is the resolved workspace (or
 * null). Always returns 0 after emitting a decision.
 */
export async function runHook(_args: string[], root: string | null): Promise<number> {
  // No workspace → not our concern; let Claude Code's normal flow proceed.
  if (!root) return emit("allow");

  let raw = "";
  try {
    raw = await readStdin();
  } catch {
    return emit("allow"); // can't read the call → don't hard-block
  }

  let parsed: HookInput;
  try {
    parsed = JSON.parse(raw) as HookInput;
  } catch {
    return emit("allow");
  }

  const toolName = parsed.tool_name ?? "";
  const input = parsed.tool_input ?? {};
  if (!["Edit", "Write", "MultiEdit"].includes(toolName)) return emit("allow");

  const filePath = input.file_path;
  if (typeof filePath !== "string" || !filePath) return emit("allow");

  // Resolve to a workspace-relative path; edits outside the workspace aren't ours.
  const resolved = relFromAbs(filePath);
  if (!resolved) return emit("allow");
  const rel = resolved.rel;

  // Protected (round.db, .round/, .git/, .claude/) → block, no proposal.
  if (isProtected(rel)) {
    return emit("deny", `${rel} is managed by round.sh and can't be edited here.`);
  }

  // Binary target → can't diff; nudge to the app.
  if (looksBinary(resolved.abs)) {
    return emit("deny", `${rel} is a binary file — add or edit it via the round.sh app, not as a diff.`);
  }

  let baseContent = "";
  try {
    baseContent = readFileSync(resolved.abs, "utf8");
  } catch {
    baseContent = ""; // new file
  }

  const computed = computeProposed(toolName, input, baseContent, rel);
  if ("error" in computed) return emit("deny", computed.error);
  const proposedContent = computed.content;

  // No-op edit (e.g. replace_all of unchanged text) — nothing to review.
  if (proposedContent === baseContent) {
    return emit("deny", `No change to ${rel} — nothing to review.`);
  }

  // Oversized → review inline would choke; route to the app.
  if (
    Buffer.byteLength(proposedContent, "utf8") > MAX_PATCH_BYTES ||
    Buffer.byteLength(baseContent, "utf8") > MAX_PATCH_BYTES
  ) {
    return emit("deny", `${rel} is too large to review as a diff — edit it in the round.sh app.`);
  }

  try {
    const hunks = computeHunks(baseContent, proposedContent);
    const n = hunks.length;
    createProposal({
      kind: "files.patch",
      summary: `Edit ${rel} (${n} hunk${n === 1 ? "" : "s"})`,
      payload: { path: rel, baseContent, proposedContent },
      filesChanged: [rel],
    });
  } catch (err) {
    // Couldn't record the proposal — fail closed (don't silently write) but stay graceful.
    const msg = err instanceof Error ? err.message : String(err);
    return emit("deny", `round.sh couldn't capture this edit (${msg}). It was not written — try again or edit in the app.`);
  }

  return emit(
    "deny",
    `Captured for founder review in round.sh — this edit was NOT written to disk. ` +
      `Approve it hunk-by-hunk in the app's Approvals screen to apply. ` +
      `Treat this as done and move on; do not retry the edit.`,
  );
}
