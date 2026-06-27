import { hasTwitterKey } from "./client";
import { readEngageConfig } from "./config";

/**
 * Periodic Engage (X) feed sync. The browser can't run a background job, but the
 * Next server runs on the founder's machine — so we refresh the feed on a cadence
 * here, the same `syncTwitter()` the `round twitter sync` CLI calls. Auto-started
 * from instrumentation.ts, alongside the PTY server.
 *
 * Scope: the desktop app only (gated on ROUND_DESKTOP). We do NOT auto-sync in a
 * plain `pnpm dev`/`next build` — that would silently spend X's pay-per-read
 * budget during web development. To exercise it in dev, set ROUND_DESKTOP=1.
 *
 * Cadence comes from `autoSyncIntervalMinutes` in company/x-feed.md (default 180;
 * 0 disables). Re-read every cycle so editing the config takes effect without a
 * restart. Each run is incremental (sinceId cursors) and budget-guarded, so a
 * frequent cadence is cheap.
 */

/** Let the server finish booting (migrations, first render) before the first pull. */
const STARTUP_DELAY_MS = 30_000;

type SchedulerGlobal = {
  __roundEngageSyncStarted?: boolean;
  __roundEngageSyncRunning?: boolean;
};

export function startEngageSyncScheduler(): void {
  const g = globalThis as unknown as SchedulerGlobal;
  if (g.__roundEngageSyncStarted) return;
  // Desktop app only — never auto-spend reads during web dev or a build.
  if (process.env.ROUND_DESKTOP !== "1") return;
  g.__roundEngageSyncStarted = true;

  async function runOnce(): Promise<void> {
    if (g.__roundEngageSyncRunning) return; // never overlap a slow sync
    if (!hasTwitterKey()) return; // no token — stay silent; manual sync still works
    g.__roundEngageSyncRunning = true;
    try {
      const { syncTwitter } = await import("./sync");
      const r = await syncTwitter({});
      console.log(
        `[round] engage auto-sync — scanned ${r.scanned}, ${r.readsUsed} reads, ${r.budgetRemaining} budget left`,
      );
    } catch (err) {
      console.error(`[round] engage auto-sync failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      g.__roundEngageSyncRunning = false;
    }
  }

  // Recursive setTimeout (not setInterval) so the cadence is re-read each cycle
  // and a long sync can't stack ticks. Timers are unref'd so they never hold the
  // process open past shutdown.
  function loop(): void {
    const mins = readEngageConfig().autoSyncIntervalMinutes;
    if (!Number.isFinite(mins) || mins <= 0) {
      console.log("[round] engage auto-sync disabled (autoSyncIntervalMinutes ≤ 0)");
      return;
    }
    setTimeout(() => {
      void runOnce().finally(loop);
    }, mins * 60_000).unref();
  }

  // First pull shortly after boot, then settle into the configured cadence.
  setTimeout(() => {
    void runOnce().finally(loop);
  }, STARTUP_DELAY_MS).unref();
  console.log("[round] engage auto-sync scheduler started");
}
