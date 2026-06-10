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
   *  budget; dequeue subtracts the SAME stored estimate so accounting can't drift. */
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

  /** Drain everything synchronously, regardless of timer state. Deterministic for tests. */
  async flushNow(): Promise<void> {
    this.clearTimer();
    while (this.q.length > 0) this.flush();
  }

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
      // Transaction-level failure (e.g. closed db): nothing committed — requeue and surface.
      this.q.unshift(...batch);
      this.byteTotal += batchBytes;
      throw err;
    }
    this.onFlush?.({ rowids, sessionIds: [...sessions] });
    if (this.q.length > 0) this.armTimer();
  }

  private armTimer(): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try { this.flush(); } catch { /* queue intact (requeued); surfaced on next flushNow */ }
    }, this.flushMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private clearTimer(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
  }
}
