/** ARGUS entrypoint — thin assembly only; all logic lives in api.ts.
 *  Boot: openDb → seed pricing (empty table only) → detectRestartGap →
 *  buildApp → serve → timers. Stop: clear timers → await writer.flushNow()
 *  BEFORE writer.close() (writer.ts contract) → server.stop → db close.
 *  §11.5: the single startup log line carries no query strings, ever. */
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { loadConfig } from "./config";
import { openDb } from "./db";
import { runBackup } from "./backup";
import { detectRestartGap } from "./gaps";
import { seedPricing, type PricingRow } from "./cost";
import { buildApp, enrichDeltas, stampCcCost } from "./api";
import { Liveness } from "./liveness";
import { Tailer } from "./tail/tailer";

const cfg = loadConfig(process.env);
const db = openDb(cfg.dbPath);

const pricingRows = db.raw.query<{ n: number }, []>(
  "SELECT COUNT(*) AS n FROM model_pricing").get()?.n ?? 0;
if (pricingRows === 0) {
  const seedPath = join(import.meta.dir, "..", "fixtures", "pricing-seed.json");
  seedPricing(db, JSON.parse(readFileSync(seedPath, "utf8")) as PricingRow[]);
}

detectRestartGap(db, Date.now(), 60_000);
// Mark alive immediately: a crash before the first 15s tick must not re-record
// the SAME pre-boot gap on the next start.
db.setMeta("last_alive_at", new Date().toISOString());

// Plan 2 capture plane: registry liveness feeds derive; the tailer watches the
// real (or env-overridden) CC + PI dirs. Zero-config: watch ~/.claude and
// ~/.pi/agent when they exist; an explicit ARGUS_CLAUDE_DIR/ARGUS_PI_DIR wins.
const liveness = new Liveness();
const claudeDir = cfg.claudeDir ?? (existsSync(join(homedir(), ".claude")) ? join(homedir(), ".claude") : null);
const piDir = cfg.piDir ?? (existsSync(join(homedir(), ".pi", "agent")) ? join(homedir(), ".pi", "agent") : null);
let tailer: Tailer | null = null;

const app = buildApp(db, {
  adminToken: cfg.adminToken,
  ingestToken: cfg.ingestToken,
  demo: cfg.demo,
  countUnkeyed: cfg.countUnkeyed,
  redactContent: cfg.redactContent,
  corsOrigin: cfg.corsOrigin,
  serverRunId: crypto.randomUUID(),
  now: () => Date.now(),
  pidFresh: (sid) => liveness.pidFreshMs(sid, Date.now()),
  // tailerStats reads `tailer` lazily — null until the tailer is constructed below.
  tailerStats: () => tailer?.stats() ?? { watched: 0, lagMs: null, paused: false, overflow: 0 },
  // §9: serve the built SPA from the sibling web/dist by default; ARGUS_STATIC_DIR
  // lets Plan-4 Docker point elsewhere. A missing dir degrades to 404 (the
  // resolver handles it), never crashes.
  staticDir: process.env.ARGUS_STATIC_DIR ?? resolve(import.meta.dir, "../web/dist"),
  diskSoftLimitBytes: cfg.diskSoftLimitBytes,
  backupDir: cfg.backupDir,
});
const { writer, derive, hub } = app.ctx;

// Boot the tailer AFTER buildApp (it needs app.ctx.pipeline/writer). Skipped
// entirely when neither dir is present — core-only mode (status reports zeros).
if (claudeDir !== null || piDir !== null) {
  tailer = new Tailer({
    db, pipeline: app.ctx.pipeline, liveness, now: () => Date.now(),
    stampCost: (env) => stampCcCost(db, env),
    writerDepth: () => app.ctx.writer.depth(),
    writerDegraded: () => app.ctx.writer.degraded,
    cfg: {
      claudeDir, piDir,
      tailWindowDays: cfg.tailWindowDays, maxWatched: cfg.maxWatched, maxLineBytes: cfg.maxLineBytes,
    },
  });
  void tailer.start();
  console.log(`argus tailer watching: cc=${claudeDir ?? "off"} pi=${piDir ?? "off"}`);
}

const server = Bun.serve({ port: cfg.port, fetch: app.fetch, idleTimeout: 0 });

const aliveTimer = setInterval(() => {
  db.setMeta("last_alive_at", new Date().toISOString());
  hub.heartbeat();
}, 15_000);
const sweepTimer = setInterval(() => {
  // Full-row enrichment (§8.2): argus.session frames carry the whole session row.
  hub.broadcastSessions(enrichDeltas(db, derive.sweep()));
}, 5_000);
(aliveTimer as { unref?: () => void }).unref?.();
(sweepTimer as { unref?: () => void }).unref?.();

// §12.7 daily DB backup: VACUUM INTO a dated file with keep-N rotate-before-write.
// §10.4: backup failure is skipped + logged + surfaced (meta), never partial.
const doBackup = () => {
  const dateStr = new Date().toISOString().slice(0, 10);
  const r = runBackup(db, cfg.backupDir, cfg.backupKeep, dateStr);
  if (r.ok) console.log(`argus backup: wrote ${r.path}${r.pruned.length ? ` (pruned ${r.pruned.length})` : ""}`);
  else console.error(`argus backup SKIPPED (surfaced, not partial): ${r.error}`);
  db.setMeta("last_backup_at", new Date().toISOString());
  db.setMeta("last_backup_ok", r.ok ? "1" : "0");
  if (!r.ok && r.error) db.setMeta("last_backup_error", r.error);
  else db.setMeta("last_backup_error", "");
};
const backupTimer = setInterval(doBackup, 24 * 3600_000);
(backupTimer as { unref?: () => void }).unref?.();
// Boot-time backup AFTER serving starts (deferred 1 min so a large VACUUM INTO
// doesn't delay first-serve); the 24h interval is the steady state.
const bootBackupTimer = setTimeout(doBackup, 60_000);
(bootBackupTimer as { unref?: () => void }).unref?.();

console.log(`argus v0.1.0 listening on http://127.0.0.1:${cfg.port} (db: ${cfg.dbPath})`);

async function doStop(): Promise<void> {
  clearInterval(aliveTimer);
  clearInterval(sweepTimer);
  clearInterval(backupTimer);
  clearTimeout(bootBackupTimer);
  await tailer?.stop();    // drain the SOURCE before the sink: the tailer feeds the writer,
                           // so stopping it first prevents in-flight tail reads from racing flushNow
  await writer.flushNow(); // MUST precede close() or queued events drop silently
  writer.close();
  server.stop(true); // true: SSE connections are long-lived; don't wait on them
  db.raw.close();
}

// Memoized stop: a second signal awaits the SAME in-flight promise — it must
// never re-enter doStop() or exit mid-flush if flushNow ever becomes truly async.
let stopPromise: Promise<void> | null = null;
const stop = (): Promise<void> => (stopPromise ??= doStop());

process.on("SIGINT", () => { void stop().finally(() => process.exit(0)); });
process.on("SIGTERM", () => { void stop().finally(() => process.exit(0)); });
