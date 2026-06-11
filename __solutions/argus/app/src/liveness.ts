/** In-memory pid/registry liveness (B9). NOT persisted: a 10s-freshness signal is dead
 *  by the time a restarted server could reload it; the registry tailer re-feeds within
 *  one poll cycle anyway. */
export class Liveness {
  private newest = new Map<string, number>(); // session_id → max updatedAt epoch ms seen

  feed(sessionId: string, updatedAtMs: number): void {
    const cur = this.newest.get(sessionId);
    if (cur === undefined || updatedAtMs > cur) this.newest.set(sessionId, updatedAtMs);
  }

  /** Age in ms at nowMs, or null if never fed. Negative clock skew clamps to 0. */
  pidFreshMs(sessionId: string, nowMs: number): number | null {
    const t = this.newest.get(sessionId);
    return t === undefined ? null : Math.max(0, nowMs - t);
  }
}
