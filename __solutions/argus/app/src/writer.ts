import type { ArgusDb } from "./db";
import type { Envelope } from "./types";
import { ingestWithElection } from "./election";

export interface FlushResult { rowids: number[]; sessionIds: string[] }

export interface WriterOpts {
  maxBatch?: number;
  flushMs?: number;
  maxQueue?: number;
  maxQueueBytes?: number;
  onFlush?: (r: FlushResult) => void;
}

interface Queued { env: Envelope; bytes: number }

/** §5.2 single serialized writer: all ingest flows enqueue here; one flush = ONE transaction.
 *  Two-tier backpressure (depth + bytes) — enqueue() returning false maps to 503 at the API layer.
 *  Synchronous internally; timers only schedule, they never overlap a running flush. */
export class Writer {
  /** Last transaction-level flush failure (telemetry; null = healthy). Set on BOTH failure
   *  paths: the flush() requeue+rethrow and the timer-path catch.
   *  TODO(§10.4): decide lastFlushError clear-on-success semantics (currently latches until restart — anti-flap). */
  lastFlushError: { ts: string; message: string } | null = null;

  /** §10.4 degraded read-only mode: latched true once a flush fails with a disk-full
   *  error (SQLITE_FULL/IOERR). While true, the API returns 507 on ingest and the UI
   *  shows the storage-full banner; reads keep working. Latches until process restart
   *  (a restart re-probes free space) — not auto-cleared mid-run, to avoid flapping. */
  degraded = false;

  private q: Queued[] = [];
  private byteTotal = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly maxBatch: number;
  private readonly flushMs: number;
  private readonly maxQueue: number;
  private readonly maxQueueBytes: number;
  private readonly onFlush?: (r: FlushResult) => void;

  constructor(private db: ArgusDb, opts: WriterOpts = {}) {
    this.maxBatch = opts.maxBatch ?? 200;
    this.flushMs = opts.flushMs ?? 50;
    this.maxQueue = opts.maxQueue ?? 10_000;
    this.maxQueueBytes = opts.maxQueueBytes ?? 256 * 1024 * 1024;
    this.onFlush = opts.onFlush;
  }

  depth(): number { return this.q.length; }
  bytes(): number { return this.byteTotal; }

  /** Admission control. False = drop (caller maps to 503).
   *  Bytes tier is a prospective check (would admission exceed the budget?) using a cheap
   *  whole-envelope JSON estimate — payload-only would let an empty-payload event through any
   *  budget; dequeue subtracts the SAME stored estimate so accounting can't drift.
   *  `.length` counts UTF-16 code units, not UTF-8 bytes — fine as an admission estimate
   *  because it's applied consistently on the way in and out. */
  enqueue(e: Envelope): boolean {
    if (this.q.length >= this.maxQueue) return false;
    const bytes = JSON.stringify(e).length;
    if (this.byteTotal + bytes > this.maxQueueBytes) return false;
    this.q.push({ env: e, bytes });
    this.byteTotal += bytes;
    if (this.q.length >= this.maxBatch) this.flush();
    else this.armTimer();
    return true;
  }

  /** Drain everything, regardless of timer state. Deterministic for tests.
   *  Synchronous today — async only for interface stability. */
  async flushNow(): Promise<void> {
    this.clearTimer();
    while (this.q.length > 0) this.flush();
  }

  /** close() only cancels the flush timer. Callers MUST `await flushNow()` before close() or
   *  queued events are silently dropped. Note the flush timer is unref'd: an otherwise-idle
   *  process can exit without flushing — hold the loop (server) or drain explicitly. */
  close(): void { this.clearTimer(); }

  /** Drain up to maxBatch in ONE transaction. ingestWithElection nests as a SAVEPOINT, so a
   *  poison event rolls back only its own work: we catch it per-event, bump the
   *  ingest_failed_events counter (inside the txn), and continue the batch.
   *  onFlush fires only AFTER the transaction commits. */
  private flush(): void {
    this.clearTimer();
    if (this.q.length === 0) return;
    const batch = this.q.splice(0, this.maxBatch);
    let batchBytes = 0;
    for (const item of batch) batchBytes += item.bytes;
    this.byteTotal -= batchBytes;

    const rowids: number[] = [];
    const sessions = new Set<string>();
    try {
      this.db.raw.transaction(() => {
        for (const { env } of batch) {
          try {
            const rowid = ingestWithElection(this.db, env);
            if (rowid !== null) { rowids.push(rowid); sessions.add(env.session_id); }
          } catch {
            this.db.bumpCounter("ingest_failed_events");
          }
        }
      })();
    } catch (err) {
      // Transaction-level failure (e.g. closed db): nothing committed — requeue in order, record, surface.
      this.q.unshift(...batch);
      this.byteTotal += batchBytes;
      this.recordFlushError(err);
      throw err;
    }
    // Durability must never be hostage to derive/SSE bugs: isolate the callback, never rethrow.
    try { this.onFlush?.({ rowids, sessionIds: [...sessions] }); }
    catch (err) { console.error("argus writer: onFlush callback threw", err); }
    if (this.q.length > 0) this.armTimer();
  }

  private armTimer(): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      // Background path: batch was requeued by flush(); recorded in lastFlushError and logged
      // here — a retry happens on the next enqueue/flushNow (no timer re-arm, no spin).
      try { this.flush(); }
      catch (err) {
        this.recordFlushError(err);
        console.error("argus writer: flush failed; batch requeued, retry on next enqueue", err);
      }
    }, this.flushMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private isDiskFull(err: unknown): boolean {
    const code = (err as { code?: string })?.code ?? "";
    // SQLITE_FULL is the precise disk-full code; SQLITE_IOERR_WRITE/_FSYNC are the
    // write-path subcodes a full FS (ENOSPC) surfaces as. A BARE SQLITE_IOERR is
    // NOT disk-full (it's the catch-all I/O bucket — locking, transient mount blips
    // on Docker binds) and must not latch a restart-required state.
    if (code === "SQLITE_FULL" || code.startsWith("SQLITE_IOERR_W")) return true;
    const msg = err instanceof Error ? err.message : String(err);
    return /disk (is )?full|out of (disk )?space|SQLITE_FULL|ENOSPC/i.test(msg);
  }

  private recordFlushError(err: unknown): void {
    this.lastFlushError = {
      ts: new Date().toISOString(),
      message: err instanceof Error ? err.message : String(err),
    };
    if (this.isDiskFull(err)) this.degraded = true;   // §10.4: latch degraded read-only
  }

  private clearTimer(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
  }
}
