/**
 * Next.js startup hook. Runs once when the server boots (dev and prod), in the
 * Node runtime only. We use it to start the local terminal PTY server so the
 * in-app terminal works without any extra process to run.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Merge in-app saved API keys (~/.round/keys.json) before anything reads them.
  const { loadStoredKeys } = await import("./lib/integrations/keys");
  loadStoredKeys();
  const { startPtyServer } = await import("./lib/terminal/pty-server");
  startPtyServer();
  // Reload terminal sessions persisted before this process started so their
  // scrollback is replayable (read-only) on the first paint after a restart.
  const { restoreFromDisk } = await import("./lib/terminal/session-registry");
  restoreFromDisk();
  const { startEngageSyncScheduler } = await import("./lib/twitter/sync-scheduler");
  startEngageSyncScheduler();
}
