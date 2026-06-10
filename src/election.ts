import { createHash } from "crypto";
import type { Envelope } from "./types";
import type { ArgusDb } from "./db";

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

/** §5.3 natural key: CC = transcript message.id; PI = responseId else id. No natId → null (unkeyed).
 *  Key = sha1(source|session_id|natId) + "|" + natId (suffix keeps the key greppable/debuggable). */
export function natKeyOf(e: Envelope): string | null {
  const p = e.payload as any;
  const natId = e.source === "cc"
    ? p?.message?.id ?? p?.id ?? null
    : p?.responseId ?? p?.message?.id ?? p?.id ?? null;
  return natId ? `${sha1(`${e.source}|${e.session_id}|${natId}`)}|${natId}` : null;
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

/** Insert + index + elect in ONE transaction. Returns inserted rowid (null when idempotent-ignored). */
export function ingestWithElection(db: ArgusDb, e: Envelope): number | null {
  return db.raw.transaction(() => {
    const rowid = db.insertEventRaw(rowOf(e));
    if (rowid === null) return null;                     // idempotent replay: no index/election side effects
    const nk = natKeyOf(e);
    if (nk === null) {
      if (hasUsage(e)) db.bumpCounter("unkeyed_usage_rows");   // quarantined: stays elected=0
      else db.raw.run("UPDATE events SET elected=1 WHERE id=?", [rowid]);
      return rowid;
    }
    db.raw.run(
      `INSERT INTO msg_index (nat_key, source, session_id, usage_present, updated_at)
       VALUES (?, ?, ?, 0, datetime('now'))
       ON CONFLICT(nat_key) DO NOTHING`,
      [nk, e.source, e.session_id]
    );
    const col = e.ingest_path === "tail" ? "tail_event_id" : "push_event_id";
    db.raw.run(
      `UPDATE msg_index SET ${col} = ?, usage_present = (usage_present OR ?), updated_at = datetime('now')
       WHERE nat_key = ?`,
      [e.event_id, hasUsage(e) ? 1 : 0, nk]
    );
    electKey(db, nk);
    return rowid;
  })();
}

/** §5.3 deterministic election: usage-bearing beats usage-less; tie → push; lone member wins.
 *  Flip clears the previous winner. Order-independent by construction (recomputed from membership). */
export function electKey(db: ArgusDb, nk: string): void {
  const m = db.raw.query(
    "SELECT push_event_id, tail_event_id, elected_event_id FROM msg_index WHERE nat_key = ?"
  ).get(nk) as any;
  if (!m) return;
  const fetch = (id: string | null) => id
    ? db.raw.query(
        `SELECT event_id, (tok_in + tok_out + tok_cache_r + tok_cache_w > 0 OR cost_usd IS NOT NULL) AS u
         FROM events WHERE event_id = ?`
      ).get(id) as any
    : null;
  const push = fetch(m.push_event_id), tail = fetch(m.tail_event_id);
  const winner = push && tail ? (Number(tail.u) && !Number(push.u) ? tail : push) : (push ?? tail);
  if (!winner) return;
  if (m.elected_event_id === winner.event_id) return;    // stable: nothing to do
  if (m.elected_event_id)
    db.raw.run("UPDATE events SET elected=0 WHERE event_id=?", [m.elected_event_id]);
  db.raw.run("UPDATE events SET elected=1 WHERE event_id=?", [winner.event_id]);
  db.raw.run("UPDATE msg_index SET elected_event_id=? WHERE nat_key=?", [winner.event_id, nk]);
}
