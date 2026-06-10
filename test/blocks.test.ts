import { test, expect } from "bun:test";
import { computeBlocks, currentBlock } from "../src/blocks";

// events = [{ts, cost_usd}] (already elected-filtered by the caller)
const E = (iso: string, c: number) => ({ ts: iso, cost_usd: c });

test("block opens floored to the UTC hour of first usage event; spans exactly 5h", () => {
  const blocks = computeBlocks([E("2026-06-10T12:34:56Z", 1)]);
  expect(blocks[0]!.start).toBe("2026-06-10T12:00:00.000Z");
  expect(blocks[0]!.end).toBe("2026-06-10T17:00:00.000Z");
  expect(blocks[0]!.spend).toBe(1);
});
test("event inside [start, end) joins; event at/after end opens a NEW floored block (gap rule)", () => {
  const blocks = computeBlocks([E("2026-06-10T12:00:00Z", 1), E("2026-06-10T16:59:59Z", 2), E("2026-06-10T17:00:00Z", 4)]);
  expect(blocks.length).toBe(2);
  expect(blocks[0]!.spend).toBe(3);
  expect(blocks[1]!.start).toBe("2026-06-10T17:00:00.000Z");
});
test("idle gap: next event after a dark stretch opens at ITS floored hour, not back-to-back", () => {
  const blocks = computeBlocks([E("2026-06-10T01:10:00Z", 1), E("2026-06-10T23:45:00Z", 1)]);
  expect(blocks[1]!.start).toBe("2026-06-10T23:00:00.000Z");
});
test("currentBlock: burn = spend/elapsed (clamped), projected = burn*5, resets_at = end; idle guard", () => {
  const now = Date.parse("2026-06-10T14:00:00Z");                 // 2h into a 12:00 block
  const cur = currentBlock([E("2026-06-10T12:30:00Z", 10)], now)!;
  expect(cur.resets_at).toBe("2026-06-10T17:00:00.000Z");
  expect(cur.burn_per_h).toBeCloseTo(5);                          // 10$/2h
  expect(cur.projected).toBeCloseTo(25);                          // *5h
  expect(currentBlock([], now)).toBeNull();                       // no usage → no block, burn 0 path
  const old = currentBlock([E("2026-06-09T01:00:00Z", 10)], now); // last block long over
  expect(old).toBeNull();
});
test("zero-spend open block: burn and projected are 0, not NaN or Infinity", () => {
  const now = Date.parse("2026-06-10T14:00:00Z");
  const cur = currentBlock([E("2026-06-10T12:30:00Z", 0)], now)!;
  expect(cur.burn_per_h).toBe(0);
  expect(cur.projected).toBe(0);
  expect(Number.isFinite(cur.burn_per_h)).toBe(true);
});
test("now before the last block's start (clock skew) → null, no nonsense burn", () => {
  expect(currentBlock([E("2026-06-10T12:30:00Z", 10)], Date.parse("2026-06-10T11:00:00Z"))).toBeNull();
});
