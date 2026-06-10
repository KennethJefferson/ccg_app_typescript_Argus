/** §8.2 SSE stream manager. Two frame families with DIFFERENT id schemes:
 *    - argus.event:   events-table rows; id = rowid; replayable (Last-Event-ID / ?since).
 *    - argus.session: derived snapshots;  id = "s:<session_id>:<session_version>" — NEVER
 *      a stream-resume cursor; clients apply only if version > what they hold.
 *  argus.hello on (re)connect carries { max_rowid, server_run_id, reset }; reset → client
 *  must full-resync via /api/snapshot. No timers in this module — api.ts owns the 15s
 *  heartbeat schedule and adapts real Bun streams to ClientSink. */
import type { ArgusDb } from "./db";
import type { SessionDelta } from "./derive";

/** write() MUST return false iff the text was queued under backpressure (contract pinned
 *  on pushToClient — returning true on every accept defeats the slow-client cap). */
export interface ClientSink { write(text: string): boolean; close(): void }
export interface SseClient { sink: ClientSink; dead: boolean; buffered: number }
export interface Hello { max_rowid: number; server_run_id: string; reset: boolean }

export interface EventRow {
  id: number;
  event_id: string;
  source: string | null;
  source_app: string | null;
  session_id: string | null;
  agent_id: string | null;
  seq: number | null;
  ts: string | null;
  kind: string | null;
  name: string | null;
  model: string | null;
  tok_in: number | null;
  tok_out: number | null;
  tok_cache_r: number | null;
  tok_cache_w: number | null;
  cost_usd: number | null;
  cost_source: string | null;
  ingest_path: string | null;
  payload: unknown;
}

const DEFAULT_MAX_CLIENT_BUFFER = 1024 * 1024;

/** One SSE frame. JSON.stringify never emits raw newlines (escaped in-string), so a single
 *  `data:` line is always wire-safe. id=null omits the id line (hello frames must not move
 *  the browser's Last-Event-ID cursor). */
export function frame(event: string, id: string | null, data: unknown): string {
  return `event: ${event}\n` + (id !== null ? `id: ${id}\n` : "") + `data: ${JSON.stringify(data)}\n\n`;
}

/** Payload column is a JSON STRING in the DB; embed it parsed so clients get event objects
 *  (per design API examples). Unparseable payloads fall back to the raw string. */
function parsePayload(p: unknown): unknown {
  if (typeof p !== "string") return p;
  try { return JSON.parse(p); } catch { return p; }
}

export class SseHub {
  private readonly maxClientBuffer: number;
  private readonly clientSet = new Set<SseClient>();

  constructor(private db: ArgusDb, private serverRunId: string, opts: { maxClientBuffer?: number } = {}) {
    this.maxClientBuffer = opts.maxClientBuffer ?? DEFAULT_MAX_CLIENT_BUFFER;
  }

  /** Reset decision, branch by branch (simple + safe; reset always errs toward resync):
   *    1. claimedRunId present and != serverRunId → reset (server restarted; rowid space
   *       may not line up with the client's cursor).
   *    2. lastEventId == null → no reset (fresh client; it bootstraps via /api/snapshot
   *       and has nothing to replay).
   *    3. non-decimal lastEventId → reset (strict /^\d+$/: the server only ever emits
   *       plain decimal ids, so "1e3"/"+2"/"-1"/empty are hand-crafted → untrustworthy).
   *    4. empty events table + non-null cursor → reset (post-prune-all there is nothing
   *       to replay against; client must resync).
   *    5. cursor n: replay starts at n+1, gapless iff n+1 >= oldest, i.e. n >= oldest-1.
   *       reset iff n < oldest - 1. */
  helloFor(lastEventId: string | null, claimedRunId?: string): Hello {
    const maxRowid = (this.db.raw
      .query<{ m: number }, []>("SELECT COALESCE(MAX(id), 0) AS m FROM events")
      .get()?.m) ?? 0;
    const hello = (reset: boolean): Hello =>
      ({ max_rowid: maxRowid, server_run_id: this.serverRunId, reset });

    if (claimedRunId != null && claimedRunId !== this.serverRunId) return hello(true);
    if (lastEventId == null) return hello(false);

    const trimmed = lastEventId.trim();
    if (!/^\d+$/.test(trimmed)) return hello(true);
    const n = Number(trimmed);

    if (maxRowid === 0) return hello(true); // empty table, non-null cursor

    const oldest = (this.db.raw
      .query<{ m: number }, []>("SELECT COALESCE(MIN(id), 0) AS m FROM events")
      .get()?.m) ?? 0;
    return hello(n < oldest - 1);
  }

  /** Page events strictly after `rowid`, ascending — the Last-Event-ID / ?since replay path.
   *  limit clamped to a non-negative integer: SQLite treats LIMIT -1 as UNBOUNDED. */
  replaySince(rowid: number, limit = 500): EventRow[] {
    limit = Math.max(0, Math.trunc(limit));
    const rows = this.db.raw
      .query<EventRow, [number, number]>(
        `SELECT id, event_id, source, source_app, session_id, agent_id, seq, ts, kind, name,
                model, tok_in, tok_out, tok_cache_r, tok_cache_w,
                cost_usd, cost_source, ingest_path, payload
         FROM events WHERE id > ? ORDER BY id LIMIT ?`
      )
      .all(rowid, limit);
    for (const r of rows) r.payload = parsePayload(r.payload);
    return rows;
  }

  /** id = rowid (the ONLY resumable id scheme). Defensively parses payload so raw rows
   *  from broadcast paths and pre-parsed replaySince rows both serialize as objects. */
  eventFrame(row: { id: number } & Record<string, unknown>): string {
    const data = "payload" in row ? { ...row, payload: parsePayload(row.payload) } : row;
    return frame("argus.event", String(row.id), data);
  }

  /** id = "s:<sid>:<version>" — version-rebase key, never a stream cursor. The whole
   *  delta/row passes through as data (clients rebase by session_version).
   *  CR/LF stripped from the id: the Envelope schema doesn't exclude control chars in
   *  session_id (api.ts-level note), and a newline-bearing id must never split the
   *  `id:` line into injected frame fields. */
  sessionFrame(sessionRow: SessionDelta & Record<string, unknown>): string {
    const safeId = `s:${sessionRow.session_id}:${sessionRow.session_version}`.replace(/[\r\n]/g, "");
    return frame("argus.session", safeId, sessionRow);
  }

  helloFrame(h: Hello): string {
    return frame("argus.hello", null, h);
  }

  /** Register a live client. Replay is the CALLER's job (api.ts: helloFor → replaySince →
   *  pushToClient per frame) BEFORE relying on broadcasts; the hub does not auto-replay. */
  addClient(sink: ClientSink): SseClient {
    const c: SseClient = { sink, dead: false, buffered: 0 };
    this.clientSet.add(c);
    return c;
  }

  removeClient(c: SseClient): void {
    this.clientSet.delete(c);
  }

  clients(): number {
    return this.clientSet.size;
  }

  /** Slow-client protection. ClientSink CONTRACT: the adapter MUST return false iff the
   *  write was queued under backpressure (e.g. desiredSize <= 0 after write); returning
   *  true on every accept defeats the slow-client cap. Backpressured bytes accrue in
   *  `buffered`; a successful write DECAYS the counter by that write's size — a success
   *  proves ~that much room opened, NOT a full drain — so intermittently-draining stalls
   *  still walk toward the cap instead of resetting it. Over the cap the client is killed
   *  (close + dead flag + removed) and reconnects via the snapshot path. `.length` counts
   *  UTF-16 code units, not UTF-8 bytes — same cheap consistent estimate writer.ts uses.
   *  A THROWING write (half-closed socket → EPIPE) is contained here: reap this client
   *  and return, so a broadcast loop never aborts and starves the remaining clients. */
  pushToClient(c: SseClient, text: string): void {
    if (c.dead) return;
    let ok = false;
    try { ok = c.sink.write(text); }
    catch {
      c.dead = true;
      try { c.sink.close(); } catch { /* sink already gone */ }
      this.clientSet.delete(c);
      return;
    }
    if (ok) { c.buffered = Math.max(0, c.buffered - text.length); return; }
    c.buffered += text.length;
    if (c.buffered > this.maxClientBuffer) {
      c.dead = true;
      try { c.sink.close(); } catch { /* sink already gone */ }
      this.clientSet.delete(c);
    }
  }

  /** Fan out committed event rows (writer onFlush path). Frame built once per row. */
  broadcastEvents(rows: ({ id: number } & Record<string, unknown>)[]): void {
    for (const row of rows) {
      const f = this.eventFrame(row);
      for (const c of [...this.clientSet]) this.pushToClient(c, f);
    }
  }

  /** Fan out derive deltas (consumes what Derive.onInsert/sweep return). */
  broadcastSessions(deltas: (SessionDelta & Record<string, unknown>)[]): void {
    for (const d of deltas) {
      const f = this.sessionFrame(d);
      for (const c of [...this.clientSet]) this.pushToClient(c, f);
    }
  }

  /** Comment frame keep-alive; api.ts owns the 15s timer. */
  heartbeat(): void {
    for (const c of [...this.clientSet]) this.pushToClient(c, ": hb\n\n");
  }
}
