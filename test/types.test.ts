import { test, expect } from "bun:test";
import { KINDS, ACTIVITY_KINDS, EnvelopeSchema, IngestBatchSchema } from "../src/types";

test("kind enum is the §4.2 set of 25 (24 + gap)", () => {
  expect(KINDS.length).toBe(25);
  for (const k of (["session_start","permission_decision","heartbeat","custom","gap"] as const)) expect(KINDS).toContain(k);
});
test("ACTIVITY_KINDS excludes heartbeat, gap, notification (§6.1)", () => {
  for (const k of (["heartbeat","gap","notification"] as const)) expect(ACTIVITY_KINDS.has(k)).toBe(false);
  expect(ACTIVITY_KINDS.has("tool_start")).toBe(true);
});
test("EnvelopeSchema: minimal valid envelope parses; bad kind rejects", () => {
  const min = { source: "cc", session_id: "s1", ts: "2026-06-10T12:00:00.000Z", kind: "user_prompt", payload: {} };
  expect(EnvelopeSchema.parse(min).schema_version).toBe(1);       // defaulted
  expect(EnvelopeSchema.parse(min).event_id).toMatch(/^[0-9a-f-]{36}$/); // server-generated uuid
  expect(() => EnvelopeSchema.parse({ ...min, kind: "nope" })).toThrow();
  expect(() => EnvelopeSchema.parse({ ...min, source: "xx" })).toThrow();
});
test("usage defaults + cost_source enum incl. unpriced (§4.1)", () => {
  const e = EnvelopeSchema.parse({ source:"pi", session_id:"s", ts:"2026-06-10T00:00:00Z", kind:"assistant_message",
    payload:{}, usage:{ input: 10, cost_usd: 0.01, cost_source: "reported" } });
  expect(e.usage.output).toBe(0);
  expect(() => EnvelopeSchema.parse({ source:"pi", session_id:"s", ts:"x", kind:"stop", payload:{},
    usage:{ cost_source:"guessed" } })).toThrow();
});
test("event_id is distinct across parses (factory default, not static)", () => {
  const min = { source: "cc", session_id: "s1", ts: "2026-06-10T12:00:00Z", kind: "heartbeat", payload: {} };
  const a = EnvelopeSchema.parse(min);
  const b = EnvelopeSchema.parse(min);
  expect(a.event_id).not.toBe(b.event_id);
});
test("IngestBatchSchema accepts {events:[...]} and a bare envelope", () => {
  const e = { source:"cc", session_id:"s", ts:"2026-06-10T00:00:00Z", kind:"stop", payload:{} };
  expect(IngestBatchSchema.parse(e).events.length).toBe(1);
  expect(IngestBatchSchema.parse({ events:[e,e] }).events.length).toBe(2);
  expect(IngestBatchSchema.parse([e, e]).events.length).toBe(2);
  expect(() => IngestBatchSchema.parse({ events: [] })).toThrow();
});
