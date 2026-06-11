/** §5.4 retention prune — ONE transaction, five ordered steps. The WAL
 *  checkpoint is deliberately NOT here: it cannot run inside a transaction,
 *  so the caller (api.ts admin route) issues it after this returns. */
import type { ArgusDb } from "./db";
import { electKey } from "./election";

export interface PruneResult {
  events_deleted: number;
  msg_index_deleted: number;
  reelected: number;
}

export function pruneOldEvents(db: ArgusDb, cutoffIso: string): PruneResult {
  let events_deleted = 0;
  let msg_index_deleted = 0;
  let reelected = 0;

  db.raw.transaction(() => {
    // 1. Collect nat_keys whose membership is about to lose at least one event —
    //    MUST happen before the delete or the affected set is unrecoverable.
    const affected = db.raw.query<{ nat_key: string }, [string]>(
      `SELECT DISTINCT m.nat_key FROM msg_index m
       WHERE EXISTS (SELECT 1 FROM events e
                     WHERE e.ts < ?1 AND e.event_id IN (m.push_event_id, m.tail_event_id))`
    ).all(cutoffIso);

    // 2. Delete old events.
    events_deleted = db.raw.run("DELETE FROM events WHERE ts < ?", [cutoffIso]).changes;

    // 3. Drop index rows where BOTH members are gone.
    msg_index_deleted = db.raw.run(
      `DELETE FROM msg_index WHERE
         (push_event_id IS NULL OR NOT EXISTS (SELECT 1 FROM events e WHERE e.event_id = msg_index.push_event_id))
         AND (tail_event_id IS NULL OR NOT EXISTS (SELECT 1 FROM events e WHERE e.event_id = msg_index.tail_event_id))`
    ).changes;

    // 4. Re-elect surviving keys (electKey requires the open transaction;
    //    it recomputes the winner from whichever members still exist).
    for (const { nat_key } of affected) {
      const survives = db.raw.query<{ x: number }, [string]>(
        "SELECT 1 AS x FROM msg_index WHERE nat_key = ?").get(nat_key);
      if (!survives) continue;
      electKey(db, nat_key);
      reelected++;
    }

    // 5. Orphaned agents/tasks only — sessions rows are KEPT per §5.4.
    //    Subquery filters NULL session_ids: NOT IN against a set containing
    //    NULL would match nothing (3-valued logic) and silently no-op.
    db.raw.run(
      "DELETE FROM agents WHERE session_id NOT IN (SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL)");
    db.raw.run(
      "DELETE FROM tasks WHERE session_id NOT IN (SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL)");
  })();

  return { events_deleted, msg_index_deleted, reelected };
}
