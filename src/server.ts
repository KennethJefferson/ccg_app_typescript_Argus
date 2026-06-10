/** ARGUS entrypoint — thin assembly only; all logic lives in api.ts.
 *  Boot: openDb → seed pricing (empty table only) → detectRestartGap →
 *  buildApp → serve → timers. Stop: clear timers → await writer.flushNow()
 *  BEFORE writer.close() (writer.ts contract) → server.stop → db close.
 *  §11.5: the single startup log line carries no query strings, ever. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config";
import { openDb } from "./db";
import { detectRestartGap } from "./gaps";
import { seedPricing, type PricingRow } from "./cost";
import { buildApp, enrichDeltas } from "./api";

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

const app = buildApp(db, {
  adminToken: cfg.adminToken,
  ingestToken: cfg.ingestToken,
  demo: cfg.demo,
  countUnkeyed: cfg.countUnkeyed,
  redactContent: cfg.redactContent,
  corsOrigin: cfg.corsOrigin,
  serverRunId: crypto.randomUUID(),
  now: () => Date.now(),
});
const { writer, derive, hub } = app.ctx;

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

console.log(`argus v0.1.0 listening on http://127.0.0.1:${cfg.port} (db: ${cfg.dbPath})`);

async function doStop(): Promise<void> {
  clearInterval(aliveTimer);
  clearInterval(sweepTimer);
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
