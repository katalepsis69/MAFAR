import { createApp } from "./app";
import { openDb } from "./db";
import { runSweep, pruneNotifications } from "./notify";
import { pickFreePort } from "./ports";

/**
 * Stop HTTP listeners and close SQLite on SIGTERM/SIGINT so wrapper supervisors
 * (such as Litestream) flush the final WAL frames before container termination.
 */
export function createShutdownHandler(
  server: { stop: (closeActiveConnections?: boolean) => Promise<void> },
  db: { close: () => void },
  timer: ReturnType<typeof setInterval>,
  exit: (code?: number) => void = process.exit,
): () => Promise<void> {
  let closing = false;
  return async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    try {
      await server.stop(true);
    } catch {
      // Best-effort listener teardown during shutdown.
    }
    try {
      db.close();
    } catch {
      // Ignore already-closed database during repeated signal teardown.
    }
    exit(0);
  };
}

if (import.meta.main) {
  if (process.argv.includes("--serve")) {
    process.env.MAFAR_SERVE_DIST ??= "1";
  }

  const dbPath = process.env.MAFAR_DB ?? "./data/mafar.db";
  // Fall back to PaaS-injected PORT (e.g. SnapDeploy) when MAFAR_PORT is unset.
  const preferred = Number(process.env.MAFAR_PORT || process.env.PORT || 4310);

  let port: number;
  try {
    port = await pickFreePort(preferred);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  if (port !== preferred) {
    console.log(`Port ${preferred} is held by another program; MAFAR server will use port ${port}.`);
  }

  const db = openDb(dbPath);
  const app = createApp(db);

  // The port bind is the single-instance guard (FR-OPS-04, FR-NOT-07): a second
  // copy cannot start, so sweeps cannot double-fire.
  const server = Bun.serve({
    port,
    // Passing `server` through lets the audit trail record the real TCP peer address
    // (FR-AUD-03) instead of a header the client controls.
    fetch: (request, srv) => app.fetch(request, { server: srv }),
  });

  /**
   * The in-process alert sweep (FR-NOT-07). No cron package and no OS scheduler (§3.4): the
   * job is idempotent and bounded, and one process is the only process, so the interval is
   * enough. Notification history is pruned at 90 days once a day; the audit trail never is
   * (FR-AUD-04).
   */
  const rawSweepMinutes = Number(process.env.MAFAR_SWEEP_MINUTES ?? 15);
  const SWEEP_MS = (Number.isFinite(rawSweepMinutes) && rawSweepMinutes > 0 ? rawSweepMinutes : 15) * 60 * 1000;
  let lastPruneDay = "";

  const timer = setInterval(() => {
    const now = new Date();
    try {
      const r = runSweep(db, now);
      if (r.notified > 0) console.log(`sweep: ${r.notified} office-document pair(s) notified, ${r.overdue} overdue, ${r.advance} due tomorrow`);
      const day = now.toISOString().slice(0, 10);
      if (day !== lastPruneDay) {
        lastPruneDay = day;
        const pruned = pruneNotifications(db, now);
        if (pruned > 0) console.log(`pruned ${pruned} read notification(s) past 90 days`);
      }
    } catch (e) {
      // A failed sweep must not take the process with it; the next tick retries (FR-NOT-07).
      console.error("sweep failed:", e);
    }
  }, SWEEP_MS);
  timer.unref?.();

  const shutdown = createShutdownHandler(server, db, timer);
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());

  console.log(`MAFAR DMS listening on http://localhost:${port} (db: ${dbPath})`);
  console.log(`alert sweep every ${SWEEP_MS / 60000} min | files: ${process.env.MAFAR_FILES_DIR ?? "data/uploads"} | backups: ${process.env.MAFAR_BACKUP_DIR ?? "NOT CONFIGURED (FR-OPS-02)"} | spa: ${process.env.MAFAR_SERVE_DIST === "1" ? (process.env.MAFAR_DIST_DIR ?? "dist") : "off (Vite serves it in dev)"}`);
}
