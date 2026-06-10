import { test, expect } from "bun:test";
import { logicalCompare } from "../src/order";
test("seq beats ts when both present; ts else; received_at tiebreak (§6.1)", () => {
  const a = { seq: 2, ts: "2026-06-10T00:00:01Z", received_at: "r1" };
  const b = { seq: 1, ts: "2026-06-10T00:00:09Z", received_at: "r2" };
  expect(logicalCompare(a, b)).toBeGreaterThan(0);            // seq wins despite later ts on b
  const c = { seq: null, ts: "2026-06-10T00:00:01Z", received_at: "r1" };
  const d = { seq: null, ts: "2026-06-10T00:00:02Z", received_at: "r0" };
  expect(logicalCompare(c, d)).toBeLessThan(0);               // ts
  expect(logicalCompare({ ...c }, { ...c, received_at: "r2" })).toBeLessThan(0); // received_at tiebreak
  // mixed seq/null falls back to ts compare:
  expect(logicalCompare({ seq: 9, ts: "2026-06-10T00:00:01Z", received_at: "" },
                        { seq: null, ts: "2026-06-10T00:00:05Z", received_at: "" })).toBeLessThan(0);
});
