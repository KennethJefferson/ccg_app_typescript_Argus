import { test, expect } from "bun:test";
import { uuidShape, tailEventId, tailOffsetEventId, contentEventId } from "../src/tail/ids";
import { EnvelopeSchema } from "../src/types";

test("uuidShape: 32 nibbles → 8-4-4-4-12 with forced version/variant", () => {
  const u = uuidShape("da39a3ee5e6b4b0d3255bfef95601890");
  expect(u).toBe("da39a3ee-5e6b-44b0-ad32-55bfef956018"); // pinned to actual impl output; ver nibble='4', variant nibble='a' (regex below is the real contract)
  expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("tailEventId: deterministic, uuid-shaped, schema-valid, distinct per input", () => {
  const a1 = tailEventId("cc", "sess-1", "uuid-line-1");
  const a2 = tailEventId("cc", "sess-1", "uuid-line-1");
  const b  = tailEventId("cc", "sess-1", "uuid-line-2");
  const c  = tailEventId("pi", "sess-1", "uuid-line-1");
  expect(a1).toBe(a2);
  expect(new Set([a1, b, c]).size).toBe(3);
  const env = EnvelopeSchema.safeParse({ event_id: a1, source: "cc", session_id: "s", ts: "2026-06-10T00:00:00Z", kind: "custom" });
  expect(env.success).toBe(true);
});

test("offset ids include the file path (subagent files share session_id)", () => {
  const main = tailOffsetEventId("cc", "sess-1", "C:/x/sess-1.jsonl", 1234);
  const agent = tailOffsetEventId("cc", "sess-1", "C:/x/sess-1/subagents/agent-a.jsonl", 1234);
  expect(main).not.toBe(agent);
  expect(tailOffsetEventId("cc", "sess-1", "C:/x/sess-1.jsonl", 1234)).toBe(main);
});

test("contentEventId: stable on same parts, changes with any part", () => {
  const a = contentEventId("cc", "s", ["task", "1", "in_progress", "Subject"]);
  expect(contentEventId("cc", "s", ["task", "1", "in_progress", "Subject"])).toBe(a);
  expect(contentEventId("cc", "s", ["task", "1", "completed", "Subject"])).not.toBe(a);
});
