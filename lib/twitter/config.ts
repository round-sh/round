import { readFileSync } from "node:fs";
import { join } from "node:path";

import { workspaceRoot } from "@/lib/workspace/paths";

import { readProductContext } from "../ai/product-context";

/**
 * Engage configuration — the founder-edited, rarely-changing knobs. Lives in
 * `<workspace>/company/x-feed.md` as YAML-ish front-matter so it's versioned and
 * git-snapshotted with the rest of the company folder (no new settings table).
 * Everything has a sane default, so the file is optional; the only value worth
 * setting by hand on day one is `selfHandle` (needed for reciprocity).
 *
 *   ---
 *   selfHandle: yourhandle
 *   monthlyReadBudget: 8000
 *   investorListId: "1790...."      # an X List you own of target investors
 *   voicesListId: "1791...."        # an X List you own of industry voices
 *   topicSearch: false
 *   overEngagementPerWeek: 3
 *   sectorTerms: ai, agents, llm, infrastructure, developer tools
 *   ---
 */

export type EngageConfig = {
  selfHandle: string | null;
  monthlyReadBudget: number;
  investorListId: string | null;
  voicesListId: string | null;
  topicSearch: boolean;
  overEngagementPerWeek: number;
  sectorTerms: string[];
  /** Include investors' replies-to-others (low-visibility reply targets). Off by default. */
  includeReplies: boolean;
  /** Max handles batched into `from:` search per sync (incremental, so this can be generous). */
  maxHandles: number;
  /** Run the LLM acquisition planner (plan.ts): topic queries + voice-discovery proposals. */
  discovery: boolean;
  /** Cap on CRM investor handles pulled per sync — keeps budget for topic search + discovery. */
  crmHandleCap: number;
  /** Desktop auto-sync cadence in minutes (0 = off). Only runs inside the desktop app. */
  autoSyncIntervalMinutes: number;
};

const DEFAULTS: EngageConfig = {
  selfHandle: null,
  monthlyReadBudget: 8000,
  investorListId: null,
  voicesListId: null,
  topicSearch: false,
  overEngagementPerWeek: 3,
  sectorTerms: [],
  includeReplies: false,
  maxHandles: 250,
  discovery: true,
  crmHandleCap: 80,
  autoSyncIntervalMinutes: 180,
};

/** Extract the YAML-ish front-matter block (between the first pair of `---`). */
function frontMatter(content: string): Record<string, string> {
  const m = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (key) out[key] = val;
  }
  return out;
}

function toList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Derive sector keywords from the company profile when not given explicitly —
 * pull the "## Sector" / "Sector:" line out of the product context and tokenize
 * it. Coarse but good enough to bias relevance; the founder can override with
 * `sectorTerms` in the front-matter.
 */
function deriveSectorTerms(): string[] {
  const { text } = readProductContext();
  if (!text) return [];
  const m = text.match(/(?:^|\n)#*\s*sector\s*[:\n]+\s*([^\n]+)/i);
  const line = m?.[1] ?? "";
  return line
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 12);
}

export function readEngageConfig(): EngageConfig {
  const root = workspaceRoot();
  let fm: Record<string, string> = {};
  if (root) {
    try {
      fm = frontMatter(readFileSync(join(root, "company", "x-feed.md"), "utf8"));
    } catch {
      /* no config file — use defaults */
    }
  }

  const explicitTerms = toList(fm.sectorTerms);
  return {
    selfHandle: fm.selfHandle?.replace(/^@/, "").trim() || DEFAULTS.selfHandle,
    monthlyReadBudget: Number(fm.monthlyReadBudget) > 0 ? Number(fm.monthlyReadBudget) : DEFAULTS.monthlyReadBudget,
    investorListId: fm.investorListId?.trim() || DEFAULTS.investorListId,
    voicesListId: fm.voicesListId?.trim() || DEFAULTS.voicesListId,
    topicSearch: /^(true|yes|1|on)$/i.test(fm.topicSearch ?? ""),
    overEngagementPerWeek: Number(fm.overEngagementPerWeek) > 0
      ? Number(fm.overEngagementPerWeek)
      : DEFAULTS.overEngagementPerWeek,
    sectorTerms: explicitTerms.length > 0 ? explicitTerms : deriveSectorTerms(),
    includeReplies: /^(true|yes|1|on)$/i.test(fm.includeReplies ?? ""),
    maxHandles: Number(fm.maxHandles) > 0 ? Number(fm.maxHandles) : DEFAULTS.maxHandles,
    // Discovery defaults ON; set `discovery: false` in the front-matter to disable.
    discovery: fm.discovery != null ? /^(true|yes|1|on)$/i.test(fm.discovery) : DEFAULTS.discovery,
    crmHandleCap: Number(fm.crmHandleCap) > 0 ? Number(fm.crmHandleCap) : DEFAULTS.crmHandleCap,
    // 0 is a valid value (disables auto-sync), so honor any finite ≥0 number;
    // fall back to the default only when the key is absent or non-numeric.
    autoSyncIntervalMinutes:
      fm.autoSyncIntervalMinutes?.trim() && Number.isFinite(Number(fm.autoSyncIntervalMinutes))
        ? Math.max(0, Math.floor(Number(fm.autoSyncIntervalMinutes)))
        : DEFAULTS.autoSyncIntervalMinutes,
  };
}
