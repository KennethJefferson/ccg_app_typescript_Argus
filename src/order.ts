/** §6.1 logical order: seq when both sides have one (same source/session stream),
 *  else ISO ts (lexical == chronological for normalized ISO-8601), else received_at. */
export interface Orderable { seq: number | null; ts: string; received_at: string; }

export function logicalCompare(a: Orderable, b: Orderable): number {
  if (a.seq != null && b.seq != null) return a.seq - b.seq;
  const t = a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0;        // ISO strings sort lexically
  if (t !== 0) return t;
  return a.received_at < b.received_at ? -1 : a.received_at > b.received_at ? 1 : 0;
}
