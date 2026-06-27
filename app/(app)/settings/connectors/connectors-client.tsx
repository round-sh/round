"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bot, Check, Loader2, Plug, RefreshCw } from "lucide-react";

import { StatCard } from "@/components/round/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { relativeDay } from "@/lib/crm/dates";
import type { ConnectorId, ConnectorState, ConnectorStatus } from "@/lib/integrations/status";
import type { SyncReport } from "@/lib/integrations/report";
import { spring } from "@/lib/motion";

import {
  previewCalcomSync,
  previewGranolaSync,
  previewMatcapSync,
  runCalcomSync,
  runGranolaSync,
  runMatcapSync,
  saveConnectorKey,
} from "../actions";

type SyncActions = {
  preview: (sinceDays?: number) => Promise<SyncReport>;
  run: (sinceDays?: number) => Promise<SyncReport>;
};

/** Sync action pair per connector that supports it. */
const SYNC: Partial<Record<ConnectorId, SyncActions>> = {
  granola: { preview: previewGranolaSync, run: runGranolaSync },
  calcom: { preview: previewCalcomSync, run: runCalcomSync },
  matcap: { preview: previewMatcapSync, run: runMatcapSync },
};

export function ConnectorsClient({
  connectors,
  company,
  pendingFromConnectors,
  now,
}: {
  connectors: ConnectorStatus[];
  company: string;
  pendingFromConnectors: number;
  /** Server-stable clock (ISO) for relative timestamps. */
  now: string;
}) {
  const nowDate = new Date(now);

  // Headline health: live connectors (configured, non-agent) and the most recent
  // sync across all of them — the 2-second "are my feeds healthy?" answer.
  const syncable = connectors.filter((c) => c.kind !== "agent");
  const liveCount = syncable.filter((c) => c.configured).length;
  const lastSyncIso = connectors
    .map((c) => c.lastUsed)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);
  const lastSync = lastSyncIso ? relativeDay(lastSyncIso, nowDate) : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Integrations connected to <span className="text-foreground">{company}</span>. Paste a key
        below to connect it (stored locally), or set it in{" "}
        <code className="font-mono text-xs">.env.local</code>; synced data always lands in the
        approval queue before it touches your CRM.
      </p>

      <div className="grid gap-3 @md/panel:grid-cols-3">
        <StatCard
          label="Live connectors"
          value={
            <>
              {liveCount}
              <span className="text-muted-foreground">/{syncable.length}</span>
            </>
          }
          sub="Configured feeds ready to sync"
        />
        <StatCard
          label="Last sync"
          value={lastSync ? `Synced ${lastSync}` : "—"}
          sub={lastSync ? "Most recent across all feeds" : "No sync run yet"}
        />
        <StatCard
          accent
          label="Waiting on you"
          value={pendingFromConnectors}
          sub={
            pendingFromConnectors > 0 ? (
              <Link
                href="/agent/approvals"
                className="text-primary underline-offset-4 hover:underline"
              >
                Review in Approvals
              </Link>
            ) : (
              "Nothing in the queue"
            )
          }
        />
      </div>

      <div className="grid gap-3 @2xl/panel:grid-cols-2">
        {connectors.map((c) => (
          <ConnectorCard key={c.id} connector={c} now={nowDate} />
        ))}
      </div>
    </div>
  );
}

/** Badge variant + label per derived connector state (Round semantic tokens). */
const STATE_BADGE: Record<ConnectorState, { label: string; className: string }> = {
  connected: {
    label: "Connected",
    className: "border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  "configured-idle": { label: "Idle", className: "" }, // outline (neutral)
  "needs-config": {
    label: "Needs setup",
    className: "border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  agent: { label: "Agent-managed", className: "" }, // secondary
};

function StatusBadge({ connector }: { connector: ConnectorStatus }) {
  const meta = STATE_BADGE[connector.state];
  if (connector.state === "agent") return <Badge variant="secondary">{meta.label}</Badge>;
  if (connector.state === "configured-idle") return <Badge variant="outline">{meta.label}</Badge>;
  return <Badge className={meta.className}>{meta.label}</Badge>;
}

/** Brand favicon (public/connectors/<id>.png), falling back to a generic icon. */
function ConnectorLogo({ id }: { id: ConnectorId }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Plug className="size-5 shrink-0 text-muted-foreground" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/connectors/${id}.png`}
      alt=""
      width={20}
      height={20}
      className="size-5 shrink-0 rounded-sm object-contain"
      onError={() => setFailed(true)}
    />
  );
}

function ConnectorCard({ connector, now }: { connector: ConnectorStatus; now: Date }) {
  const sync = SYNC[connector.id];
  const synced = relativeDay(connector.lastUsed, now);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ConnectorLogo id={connector.id} />
          {connector.name}
        </CardTitle>
        <CardDescription>{connector.blurb}</CardDescription>
        <CardAction>
          <StatusBadge connector={connector} />
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-1.5 text-xs text-muted-foreground">
        {connector.state === "agent" ? (
          <>
            {connector.count > 0 && (
              <p>
                <span className="tabular-nums text-foreground">{connector.count}</span>{" "}
                {connector.countNoun}
                {connector.count === 1 ? "" : "s"}
                {synced ? ` · last ${synced}` : ""}
              </p>
            )}
            <p>
              {connector.id === "gmail"
                ? "Gmail access is managed in Claude — authenticate the connector in a session. The agent reads investor threads and proposes logged emails, CRM updates, tasks, and outreach drafts. It never sends email; you do."
                : "Google Calendar access is managed in Claude — authenticate the connector in a session. The agent reads investor events and proposes them as logged meetings."}
            </p>
          </>
        ) : connector.configured ? (
          <>
            <p>
              {connector.count > 0 ? (
                <>
                  <span className="tabular-nums text-foreground">{connector.count}</span>{" "}
                  {connector.countNoun}
                  {connector.count === 1 ? "" : "s"}
                  {synced ? ` · synced ${synced}` : ""}
                </>
              ) : (
                "No activity yet — run a sync to pull recent meetings."
              )}
            </p>
            {connector.id === "granola" && (
              <p>
                {connector.mcp
                  ? "MCP server registered — authenticate with /mcp in a workspace terminal for per-meeting reads."
                  : "MCP server not registered in this workspace."}
              </p>
            )}
            {connector.id === "matcap" && (
              <p>
                {connector.mcp
                  ? "MCP server registered — the agent can browse the advisor pipeline with /mcp in a workspace terminal."
                  : "MCP server not registered in this workspace."}
              </p>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <p>
              Needs setup — paste your{" "}
              <span className="font-mono text-foreground">{connector.envVar}</span> below, or add it
              to <span className="font-mono text-foreground">.env.local</span>.
            </p>
            {connector.envVar && <KeyInput envVar={connector.envVar} />}
          </div>
        )}
      </CardContent>

      {sync && connector.configured && (
        <CardFooter>
          <SyncControls connectorName={connector.name} actions={sync} />
        </CardFooter>
      )}
    </Card>
  );
}

/** Inline API-key entry for a not-yet-configured connector. Saves to the local
 * key store and refreshes so the card flips to configured. */
function KeyInput({ envVar }: { envVar: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onSave = () =>
    start(async () => {
      setError(null);
      const res = await saveConnectorKey(envVar, value);
      if (!res.ok) {
        setError(res.error ?? "Save failed.");
      } else {
        setValue("");
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          type="password"
          value={value}
          placeholder={`Paste ${envVar}`}
          autoComplete="off"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.trim()) onSave();
          }}
        />
        <Button size="sm" onClick={onSave} disabled={pending || !value.trim()} className="shrink-0 gap-1.5">
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
        </Button>
      </div>
      {error ? <span className="text-xs text-rose-500">{error}</span> : null}
      <span className="text-[11px] text-muted-foreground">
        Stored locally in ~/.round/keys.json — never committed.
      </span>
    </div>
  );
}

function SyncControls({
  connectorName,
  actions,
}: {
  connectorName: string;
  actions: SyncActions;
}) {
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<SyncReport | null>(null);
  const [created, setCreated] = useState<SyncReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doPreview = () => {
    setError(null);
    setCreated(null);
    startTransition(async () => {
      try {
        setPreview(await actions.preview());
      } catch (e) {
        setError(e instanceof Error ? e.message : "unknown error");
      }
    });
  };

  const doRun = () => {
    setError(null);
    startTransition(async () => {
      try {
        const report = await actions.run();
        setCreated(report);
        setPreview(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "unknown error");
      }
    });
  };

  const proposedCount = created?.proposed.length ?? 0;

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={doPreview} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now
        </Button>
        {preview && preview.proposed.length > 0 && (
          <Button size="sm" onClick={doRun} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Check />} Create{" "}
            {preview.proposed.length} proposal{preview.proposed.length === 1 ? "" : "s"}
          </Button>
        )}
      </div>

      {/* Skeleton placeholder row (not a blocking spinner) while the sync runs. */}
      {pending && (
        <div className="flex flex-col gap-1.5" aria-hidden>
          <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      )}

      {error && (
        <p className="text-xs text-destructive">
          Sync hit an error: {error}.{" "}
          <button
            type="button"
            onClick={doPreview}
            className="underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Try again
          </button>
        </p>
      )}

      {!pending && created && (
        <AnimatePresence mode="wait">
          {proposedCount > 0 ? (
            // Post-sync proposal pill — the propose→approve handoff, first-class.
            // Reuses the AgentProposalBanner visual idiom (dashed primary/5 +
            // Bot icon + spring entrance) and links the count to Approvals.
            <motion.div
              key="proposed"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={spring.gentle}
              className="flex items-center gap-2.5 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2"
            >
              <Bot className="size-4 shrink-0 text-primary" />
              <p className="min-w-0 flex-1 text-xs text-foreground">
                Proposed {proposedCount} meeting{proposedCount === 1 ? "" : "s"} —{" "}
                <Link
                  href="/agent/approvals"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  review in Approvals
                </Link>
                .
              </p>
              {/* One-shot Check bounce as the completion cue (motion-safe). */}
              <motion.span
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={spring.gentle}
                className="shrink-0"
              >
                <Check className="size-4 text-primary" />
              </motion.span>
            </motion.div>
          ) : (
            <motion.p
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-xs text-muted-foreground"
            >
              Nothing new to propose.
            </motion.p>
          )}
        </AnimatePresence>
      )}

      {!pending && preview && !created && (
        <PreviewReport report={preview} connectorName={connectorName} />
      )}
    </div>
  );
}

function PreviewReport({
  report,
  connectorName,
}: {
  report: SyncReport;
  connectorName: string;
}) {
  if (report.proposed.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {connectorName}: scanned {report.scanned}, nothing new to propose
        {report.skippedKnown > 0 ? ` (${report.skippedKnown} already synced or reviewed)` : ""}
        {report.unmatched.length > 0 ? ` · ${report.unmatched.length} unmatched` : ""}.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p>
        {report.proposed.length} match{report.proposed.length === 1 ? "" : "es"} ready
        {report.skippedKnown > 0 ? ` · ${report.skippedKnown} already synced` : ""}
        {report.unmatched.length > 0 ? ` · ${report.unmatched.length} unmatched` : ""}:
      </p>
      <ul className="flex flex-col gap-0.5">
        {report.proposed.map((p) => (
          <li key={p.externalId} className="flex items-baseline gap-1.5">
            <span className="tabular-nums">{p.date}</span>
            <span className="min-w-0 flex-1 truncate text-foreground">{p.title}</span>
            <span className="shrink-0">
              → {p.match.investorName} ({p.match.confidence})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
