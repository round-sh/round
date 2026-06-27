import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { workspaceRoot } from "@/lib/workspace/paths";

/**
 * The founder's side of the talking-points prompt: every markdown doc in the
 * workspace's company/ folder (the scaffold seeds company/profile.md; founders
 * keep pitch + terms docs there per the workspace CLAUDE.md). Empty-safe — no
 * workspace or no docs returns { text: "", files: [] } and the prompt falls
 * back to investor-side-only points.
 */

const MAX_CONTEXT_BYTES = 16_000;

export function readProductContext(): { text: string; files: string[] } {
  const root = workspaceRoot();
  if (!root) return { text: "", files: [] };
  const dir = join(root, "company");

  let entries: string[];
  try {
    // voice.md is the founder's voice guide (Settings → Voice & tone); it's
    // injected separately into draft prompts, so keep it out of the facts context.
    entries = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "voice.md");
  } catch {
    return { text: "", files: [] };
  }

  const files: string[] = [];
  const blocks: string[] = [];
  let budget = MAX_CONTEXT_BYTES;
  for (const name of entries.sort()) {
    const path = join(dir, name);
    try {
      if (!statSync(path).isFile()) continue;
      const content = readFileSync(path, "utf8").trim();
      if (!content) continue;
      const block = `## ${name}\n\n${content.slice(0, budget)}`;
      blocks.push(block);
      files.push(join("company", name));
      budget -= block.length;
      if (budget <= 0) break;
    } catch {
      /* skip unreadable files */
    }
  }
  return { text: blocks.join("\n\n"), files };
}
