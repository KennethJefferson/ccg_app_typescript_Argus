export interface UsageEvent { ts: string; cost_usd: number | null; tok?: number }
export interface Block { start: string; end: string; spend: number; event_count: number }
export interface CurrentBlock extends Block { burn_per_h: number; projected: number; resets_at: string }

const H5 = 5 * 3600_000;
const floorUtcHour = (ms: number) => ms - (ms % 3600_000);

export function computeBlocks(events: UsageEvent[]): Block[] {
  const sorted = [...events].filter(e => Number.isFinite(Date.parse(e.ts)))
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const blocks: Block[] = [];
  let open: { startMs: number; endMs: number; spend: number; event_count: number } | null = null;
  for (const e of sorted) {
    const t = Date.parse(e.ts);
    if (!open || t >= open.endMs) {
      if (open) blocks.push(toBlock(open));
      const startMs = floorUtcHour(t);
      open = { startMs, endMs: startMs + H5, spend: 0, event_count: 0 };
    }
    open.spend += e.cost_usd ?? 0;
    open.event_count += 1;
  }
  if (open) blocks.push(toBlock(open));
  return blocks;
  function toBlock(o: { startMs: number; endMs: number; spend: number; event_count: number }): Block {
    return { start: new Date(o.startMs).toISOString(), end: new Date(o.endMs).toISOString(), spend: o.spend, event_count: o.event_count };
  }
}

export function currentBlock(events: UsageEvent[], nowMs: number): CurrentBlock | null {
  const blocks = computeBlocks(events);
  const last = blocks[blocks.length - 1];
  if (!last) return null;
  const endMs = Date.parse(last.end);
  if (nowMs >= endMs) return null;
  const startMs = Date.parse(last.start);
  if (nowMs < startMs) return null;                                              // clock skew: block "hasn't started" — don't extrapolate
  const elapsedH = Math.min(Math.max((nowMs - startMs) / 3600_000, 1 / 60), 5);   // clamp (ε=1min, max 5h)
  const burn = last.spend === 0 ? 0 : last.spend / elapsedH;
  return { ...last, burn_per_h: burn, projected: burn * 5, resets_at: last.end };
}
