/** §6.1 logical order: seq when both sides have one (same source/session stream),
 *  else ISO ts, else received_at.
 *  HARD PRECONDITION: inputs MUST be pipeline-normalized fixed-form ISO-8601 (T7 enforces);
 *  lexical compare is only valid then.
 *  Not a strict weak order under mixed seq/null with non-monotone ts (spec-inherited, §6.1):
 *  fine as a sort comparator, do not derive equivalence classes from it. */
export interface Orderable { seq: number | null; ts: string; received_at: string; }

export function logicalCompare(a: Orderable, b: Orderable): number {
  if (a.seq != null && b.seq != null) return a.seq - b.seq;
  const t = a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0;        // ISO strings sort lexically
  if (t !== 0) return t;
  return a.received_at < b.received_at ? -1 : a.received_at > b.received_at ? 1 : 0;
}
