import { describe, test, expect } from "vitest";
import { bucketEvents } from "../lib/pulse";
import type { EventRow } from "../lib/types";

const ev = (tsMs: number): EventRow =>
  ({ id: tsMs, event_id: String(tsMs), source: "cc", source_app: "a", session_id: "s",
     agent_id: null, seq: null, ts: new Date(tsMs).toISOString(), kind: "tool_start",
     name: null, model: null, tok_in: null, tok_out: null, tok_cache_r: null, tok_cache_w: null,
     cost_usd: null, cost_source: null, ingest_path: "hook", payload: {} });

describe("pulse bucketing", () => {
  test("produces exactly 60 buckets", () => {
    const now = 1_700_000_000_000;
    const b = bucketEvents([ev(now - 1000)], now, 60_000);
    expect(b.length).toBe(60);
  });
  test("counts an event into the correct bucket for a 1m window", () => {
    const now = 1_700_000_000_000;
    const windowMs = 60_000;
    const b = bucketEvents([ev(now - 500)], now, windowMs);
    expect(b[59]).toBe(1);
    expect(b.reduce((a, c) => a + c, 0)).toBe(1);
  });
  test("events older than the window are dropped", () => {
    const now = 1_700_000_000_000;
    const b = bucketEvents([ev(now - 120_000)], now, 60_000);
    expect(b.reduce((a, c) => a + c, 0)).toBe(0);
  });
});
