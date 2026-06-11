import type { ArgusDb } from "./db";
import { recordGap } from "./gaps";

/** §6.4: PI ring-buffer overflow surfaces as seq holes on push rows. A seq DECREASE is an
 *  extension restart (new epoch), never a hole. Lazy-init per session from MAX(seq) so a
 *  server restart can't fire false holes. Called from onFlush AFTER commit. */
export class SeqTracker {
  private last = new Map<string, { seq: number; ts: string }>();

  constructor(private db: ArgusDb) {}

  noteBatch(rowids: number[]): void {
    const ids = rowids.filter((x): x is number => typeof x === "number");
    if (ids.length === 0) return;
    const rows = this.db.raw.query<any, any[]>(
      `SELECT session_id, seq, ts FROM events
       WHERE id IN (${ids.map(() => "?").join(",")}) AND source='pi' AND seq IS NOT NULL AND ingest_path != 'tail'
       ORDER BY session_id, seq`
    ).all(...ids);
    for (const r of rows) {
      let prev = this.last.get(r.session_id);
      if (prev === undefined) {
        const m = this.db.raw.query<{ s: number | null; t: string | null }, [string, string]>(
          `SELECT seq AS s, ts AS t FROM events
           WHERE source='pi' AND session_id=? AND seq IS NOT NULL AND id NOT IN (SELECT value FROM json_each(?))
           ORDER BY seq DESC LIMIT 1`
        ).get(r.session_id, JSON.stringify(ids)) as any;
        prev = m?.s != null ? { seq: m.s, ts: m.t ?? r.ts } : undefined;
      }
      if (prev !== undefined && r.seq > prev.seq + 1) {
        recordGap(this.db, { source: "pi", session_id: r.session_id, from_ts: prev.ts, to_ts: r.ts, reason: "pi_seq_hole",
          kinds_possibly_lost: ["turn_start", "turn_end", "tool_start", "tool_end", "assistant_message"] });
      }
      const cur = this.last.get(r.session_id);
      if (cur === undefined || r.seq > cur.seq || r.seq < cur.seq - 1) this.last.set(r.session_id, { seq: r.seq, ts: r.ts });
    }
  }
}
