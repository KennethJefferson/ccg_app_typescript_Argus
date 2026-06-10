import { createHash } from "crypto";
import type { Statement } from "bun:sqlite";
import type { Envelope } from "./types";
import type { ArgusDb } from "./db";

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

/** §5.3 natural key: CC = transcript message.id; PI = responseId else id. No natId → null (unkeyed).
 *  Key = sha1(source|session_id|natId). */
export function natKeyOf(e: Envelope): string | null {
  const p = e.payload as any;
  const natId = e.source === "cc"
    ? p?.message?.id ?? p?.id ?? null
    : p?.responseId ?? p?.message?.id ?? p?.id ?? null;
  return natId ? sha1(`${e.source}|${e.session_id}|${natId}`) : null;
}

const hasUsage = (e: Envelope) =>
  e.usage.input + e.usage.output + e.usage.cache_read + e.usage.cache_write > 0 || e.usage.cost_usd != null;

/** Map an Envelope to an events-table column record. Exported — the writer reuses it. */
export function rowOf(e: Envelope): Record<string, unknown> {
  return {
    event_id: e.event_id, schema_version: e.schema_version, source: e.source, source_app: e.source_app,
    session_id: e.session_id, agent_id: e.agent_id, parent_agent_id: e.parent_agent_id, seq: e.seq,
    ts: e.ts, kind: e.kind, name: e.name, model: e.model, provider: e.provider, cwd: e.cwd,
    tok_in: e.usage.input, tok_out: e.usage.output, tok_cache_r: e.usage.cache_read, tok_cache_w: e.usage.cache_write,
    cost_usd: e.usage.cost_usd, cost_source: e.usage.cost_source, ingest_path: e.ingest_path,
    payload: JSON.stringify(e.payload), data_version: 1,
  };
}

/** Hot-path statements, lazily prepared once per ArgusDb. Caller-owned via raw.prepare() —
 *  immune to the 20-slot never-evicting query() cache that batch ingest would thrash. */
interface PreparedSet {
  electById: Statement;        // unkeyed non-usage rows elect themselves
  idxInsert: Statement;        // msg_index membership upsert (DO NOTHING on conflict)
  idxSetPush: Statement;       // record push-side event id + usage flag
  idxSetTail: Statement;       // record tail-side event id + usage flag
  idxGet: Statement;           // membership read for election
  memberGet: Statement;        // member usage-bearing check
  demoteByEventId: Statement;  // clear previous winner
  electByEventId: Statement;   // crown new winner
  idxSetElected: Statement;    // persist winner on the index row
}

const prepared = new WeakMap<ArgusDb, PreparedSet>();

function stmts(db: ArgusDb): PreparedSet {
  let s = prepared.get(db);
  if (s) return s;
  s = {
    electById: db.raw.prepare("UPDATE events SET elected=1 WHERE id=?"),
    idxInsert: db.raw.prepare(
      `INSERT INTO msg_index (nat_key, source, session_id, usage_present, updated_at)
       VALUES (?, ?, ?, 0, datetime('now'))
       ON CONFLICT(nat_key) DO NOTHING`),
    idxSetPush: db.raw.prepare(
      `UPDATE msg_index SET push_event_id = ?, usage_present = (usage_present OR ?), updated_at = datetime('now')
       WHERE nat_key = ?`),
    idxSetTail: db.raw.prepare(
      `UPDATE msg_index SET tail_event_id = ?, usage_present = (usage_present OR ?), updated_at = datetime('now')
       WHERE nat_key = ?`),
    idxGet: db.raw.prepare(
      "SELECT push_event_id, tail_event_id, elected_event_id FROM msg_index WHERE nat_key = ?"),
    memberGet: db.raw.prepare(
      `SELECT event_id, (tok_in + tok_out + tok_cache_r + tok_cache_w > 0 OR cost_usd IS NOT NULL) AS u
       FROM events WHERE event_id = ?`),
    demoteByEventId: db.raw.prepare("UPDATE events SET elected=0 WHERE event_id=?"),
    electByEventId: db.raw.prepare("UPDATE events SET elected=1 WHERE event_id=?"),
    idxSetElected: db.raw.prepare("UPDATE msg_index SET elected_event_id=? WHERE nat_key=?"),
  };
  prepared.set(db, s);
  return s;
}

/** Insert + index + elect in ONE transaction. Returns inserted rowid (null when idempotent-ignored).
 *  Nest-safe: inside an enclosing transaction this becomes a SAVEPOINT (verified Bun 1.3.11);
 *  a throw rolls back only this event's work and rethrows. */
export function ingestWithElection(db: ArgusDb, e: Envelope): number | null {
  const s = stmts(db);
  return db.raw.transaction(() => {
    const rowid = db.insertEventRaw(rowOf(e));
    if (rowid === null) return null;                     // idempotent replay: no index/election side effects
    const nk = natKeyOf(e);
    if (nk === null) {
      if (hasUsage(e)) db.bumpCounter("unkeyed_usage_rows");   // quarantined: stays elected=0
      else s.electById.run(rowid);
      return rowid;
    }
    s.idxInsert.run(nk, e.source, e.session_id);
    (e.ingest_path === "tail" ? s.idxSetTail : s.idxSetPush).run(e.event_id, hasUsage(e) ? 1 : 0, nk);
    electKey(db, nk);
    return rowid;
  })();
}

/** §5.3 deterministic election: usage-bearing beats usage-less; tie → push; lone member wins.
 *  Flip clears the previous winner. Order-independent by construction (recomputed from membership). */
export function electKey(db: ArgusDb, nk: string): void {
  if (!db.raw.inTransaction) throw new Error("electKey requires an open transaction");
  const s = stmts(db);
  const m = s.idxGet.get(nk) as any;
  if (!m) return;
  const fetch = (id: string | null) => id ? s.memberGet.get(id) as any : null;
  const push = fetch(m.push_event_id), tail = fetch(m.tail_event_id);
  const winner = push && tail ? (Number(tail.u) && !Number(push.u) ? tail : push) : (push ?? tail);
  if (!winner) return;
  if (m.elected_event_id === winner.event_id) return;    // stable: nothing to do
  if (m.elected_event_id) s.demoteByEventId.run(m.elected_event_id);
  s.electByEventId.run(winner.event_id);
  s.idxSetElected.run(winner.event_id, nk);
}
