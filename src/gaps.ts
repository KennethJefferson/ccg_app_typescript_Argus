import type { ArgusDb } from "./db";
import { EnvelopeSchema } from "./types";
import { ingestWithElection } from "./election";

export interface GapRecord {
  source: "cc" | "pi" | "all";
  session_id: string | null;
  from_ts: string;
  to_ts: string;
  reason: string;
  kinds_possibly_lost: string[];
}

/** Insert a gap row + synthesize a gap event in ONE transaction.
 *  The synthesized event uses session_id "_collector" when session_id is null —
 *  a visibly-synthetic sentinel. The derive sweep will orphan-rescue a session row
 *  for it; since "gap" is excluded from ACTIVITY_KINDS the session never registers
 *  activity, so it resolves unknown→done within a sweep or two and then leaves the
 *  sweep set permanently. */
export function recordGap(db: ArgusDb, g: GapRecord): void {
  db.raw.transaction(() => {
    db.raw.run(
      `INSERT INTO gaps (source, session_id, from_ts, to_ts, reason, kinds_possibly_lost)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [g.source, g.session_id, g.from_ts, g.to_ts, g.reason, JSON.stringify(g.kinds_possibly_lost)]
    );

    // Synthesized gap event: source must be "cc"|"pi" (Zod enum); for "all" gaps use "cc".
    const evSource = g.source === "all" ? "cc" : g.source;
    const envelope = EnvelopeSchema.parse({
      event_id: crypto.randomUUID(),
      source: evSource,
      session_id: g.session_id ?? "_collector",
      kind: "gap",
      ts: g.to_ts,
      name: g.reason,
      payload: { ...g },
    });

    ingestWithElection(db, envelope);
  })();
}

/** Check last_alive_at meta key on boot. If absent → first boot, no gap (return false).
 *  If older than thresholdMs → record a gap and return true. Fresh → false. */
export function detectRestartGap(db: ArgusDb, nowMs: number, thresholdMs: number): boolean {
  const lastAlive = db.getMeta("last_alive_at");
  if (lastAlive === null) return false;

  const lastMs = Date.parse(lastAlive);
  if (Number.isNaN(lastMs)) return false;        // corrupt meta: never record a garbage-from_ts gap every boot
  if (nowMs - lastMs <= thresholdMs) return false;

  recordGap(db, {
    source: "all",
    session_id: null,
    from_ts: lastAlive,
    to_ts: new Date(nowMs).toISOString(),
    reason: "collector_down",
    // §4.4 P-list: event kinds that may have occurred while blind
    kinds_possibly_lost: ["permission_request", "notification", "stop", "turn_start", "turn_end"],
  });
  return true;
}

/** Return all gap rows (newest first, capped at 100) for Status/API consumption. */
export function openGaps(db: ArgusDb): (GapRecord & { id: number })[] {
  const rows = db.raw.query<{
    id: number; source: string; session_id: string | null;
    from_ts: string; to_ts: string; reason: string; kinds_possibly_lost: string;
  }, []>(
    "SELECT id, source, session_id, from_ts, to_ts, reason, kinds_possibly_lost FROM gaps ORDER BY id DESC LIMIT 100"
  ).all();

  return rows.map((r) => ({
    id: r.id,
    source: r.source as GapRecord["source"],
    session_id: r.session_id,
    from_ts: r.from_ts,
    to_ts: r.to_ts,
    reason: r.reason,
    kinds_possibly_lost: JSON.parse(r.kinds_possibly_lost),
  }));
}
