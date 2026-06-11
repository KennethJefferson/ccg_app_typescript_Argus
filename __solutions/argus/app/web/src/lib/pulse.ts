import type { EventRow } from "./types";

/** Bucket events into 60 equal time bins over [now-windowMs, now]. Returns
 *  counts oldest→newest. windowMs/60 is the bin width. */
export function bucketEvents(events: EventRow[], nowMs: number, windowMs: number): number[] {
  const buckets = new Array(60).fill(0);
  const binMs = windowMs / 60;
  const start = nowMs - windowMs;
  for (const e of events) {
    const t = e.ts ? Date.parse(e.ts) : NaN;
    if (Number.isNaN(t) || t < start || t > nowMs) continue;
    const idx = Math.min(59, Math.floor((t - start) / binMs));
    buckets[idx]++;
  }
  return buckets;
}

export const RANGES = [
  { label: "1m", ms: 60_000 },
  { label: "3m", ms: 180_000 },
  { label: "5m", ms: 300_000 },
  { label: "10m", ms: 600_000 },
] as const;
