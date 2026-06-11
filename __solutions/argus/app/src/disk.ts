import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Sum of regular-file sizes directly in `dir` (non-recursive — backup dir is flat).
 *  Missing/unreadable dir → 0. */
export function dirSize(dir: string): number {
  let total = 0;
  try {
    for (const name of readdirSync(dir)) {
      try { const st = statSync(join(dir, name)); if (st.isFile()) total += st.size; } catch { /* skip */ }
    }
  } catch { return 0; }
  return total;
}

/** Days until `usedBytes` reaches `softLimitBytes` at `perDayBytes` growth.
 *  null when there's no limit or growth is non-positive (never reached);
 *  0 when already at/over the limit. Floor to whole days. */
export function projectedDaysToLimit(usedBytes: number, softLimitBytes: number | null, perDayBytes: number): number | null {
  if (softLimitBytes == null) return null;
  if (usedBytes >= softLimitBytes) return 0;
  if (perDayBytes <= 0) return null;
  return Math.floor((softLimitBytes - usedBytes) / perDayBytes);
}
