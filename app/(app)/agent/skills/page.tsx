import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { CopyCommand } from "@/components/round/copy-command";
import { SectionCard } from "@/components/round/section-card";
import {
  aggregateActivity,
  SkillActivityLine,
  type SkillActivity,
} from "@/components/round/skill-activity-line";
import { StatCard } from "@/components/round/stat-card";
import { skillActivityByKind, type KindActivity } from "@/lib/agent/activity";
import { listAgents, listSkills, type AgentInfo, type SkillInfo } from "@/lib/agent/skills";
import { workspaceRoot } from "@/lib/workspace/paths";

export const dynamic = "force-dynamic";

/** Dashed placeholder used for both the no-workspace and nothing-found cases. */
function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card/40 p-10 text-center">
      <p className="text-sm text-foreground">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/** The `round ...` CLI invocation a skill maps to, mirroring the slash command. */
function cliFor(skill: string): string {
  return `round skill ${skill}`;
}

/** Subagents this skill spawns, derived from the agents' `usedBy` join. */
function spawnedBy(skill: SkillInfo, agents: AgentInfo[]): AgentInfo[] {
  return agents.filter((a) => a.usedBy.includes(skill.name));
}

export default async function SkillsPage() {
  const root = workspaceRoot();
  if (!root) {
    return (
      <EmptyState
        title="No workspace selected."
        hint="Open a fundraise workspace to see the skills and subagents your agent can use."
      />
    );
  }

  const skills = listSkills(root);
  const agents = listAgents(root);

  if (skills.length === 0 && agents.length === 0) {
    return (
      <EmptyState
        title="No skills yet."
        hint="Skills live in .claude/skills/<name>/SKILL.md inside your workspace."
      />
    );
  }

  const activityByKind = skillActivityByKind();

  // Per-skill activity, joined from the kinds each skill declares it `proposes`.
  // Attribution is advisory (a kind can be emitted by several skills), so this is
  // "proposals of kinds this skill emits", not a hard per-skill count.
  const activityFor = (skill: SkillInfo): SkillActivity =>
    aggregateActivity(
      skill.proposes
        .map((kind) => activityByKind[kind])
        .filter((a): a is KindActivity => Boolean(a)),
    );

  // Header strip figures.
  const totalProposed = Object.values(activityByKind).reduce((n, a) => n + a.proposed, 0);
  const pendingFromSkills = skills.reduce((n, s) => n + activityFor(s).pending, 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Skills" value={skills.length} />
        <StatCard label="Subagents" value={agents.length} />
        <StatCard label="Proposals generated" value={totalProposed} sub="this raise" />
        <StatCard
          label="Pending from skills"
          value={pendingFromSkills}
          accent={pendingFromSkills > 0}
          sub={pendingFromSkills > 0 ? "awaiting review" : "all clear"}
        />
      </div>

      <SectionCard title="Skills" defaultOpen summary={<span className="text-xs tabular-nums text-muted-foreground">{skills.length}</span>}>
        {skills.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No skills yet. Skills live in .claude/skills/&lt;name&gt;/SKILL.md inside your workspace.
          </p>
        ) : (
          <div className="divide-y">
            {skills.map((s) => {
              const activity = activityFor(s);
              const spawns = spawnedBy(s, agents);
              return (
                <div key={`${s.scope}-${s.dir}`} className="flex flex-col gap-2.5 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-sm text-foreground">/{s.name}</code>
                    <Badge variant={s.scope === "workspace" ? "secondary" : "outline"}>{s.scope}</Badge>
                  </div>

                  {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}

                  {s.proposes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-muted-foreground">proposes</span>
                      {s.proposes.map((kind) => (
                        <Badge key={kind} variant="outline" className="font-mono text-[11px]">
                          {kind}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <SkillActivityLine activity={activity} />

                  <div className="flex flex-wrap items-center gap-2">
                    <CopyCommand value={`/${s.name}`} />
                    <CopyCommand value={cliFor(s.name)} />
                    {activity.pending > 0 && (
                      <Link
                        href="/agent/approvals"
                        className="rounded-md px-1 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        Review {activity.pending} in Approvals →
                      </Link>
                    )}
                  </div>

                  {spawns.length > 0 && (
                    <div className="mt-1 flex flex-col gap-2 border-l-2 border-border/60 pl-3">
                      <span className="text-xs font-medium text-muted-foreground">spawns</span>
                      {spawns.map((a) => (
                        <div key={a.name} className="flex flex-col gap-1">
                          <span className="text-sm text-foreground">{a.name}</span>
                          {a.description && (
                            <p className="text-xs text-muted-foreground">{a.description}</p>
                          )}
                          {a.tools.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-medium text-muted-foreground">tools</span>
                              {a.tools.map((t) => (
                                <Badge key={t} variant="outline">
                                  {t}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {agents.length > 0 && <UnusedSubagents agents={agents} />}
    </div>
  );
}

/**
 * Subagents that no skill spawns render here, so the registry still inventories
 * every agent the workspace ships even when nothing wires it in yet.
 */
function UnusedSubagents({ agents }: { agents: AgentInfo[] }) {
  const orphans = agents.filter((a) => a.usedBy.length === 0);
  if (orphans.length === 0) return null;

  return (
    <SectionCard
      title="Subagents"
      description="Defined but not yet spawned by any skill."
      summary={<span className="text-xs tabular-nums text-muted-foreground">{orphans.length}</span>}
    >
      <div className="divide-y">
        {orphans.map((a) => (
          <div key={a.name} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
            <span className="text-sm text-foreground">{a.name}</span>
            {a.description && <p className="text-sm text-muted-foreground">{a.description}</p>}
            {a.tools.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">tools</span>
                {a.tools.map((t) => (
                  <Badge key={t} variant="outline">
                    {t}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
