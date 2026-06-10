import { test, expect } from "bun:test";
import { deriveStatus, type SessionView } from "../src/status";

const T0 = Date.parse("2026-06-10T12:00:00.000Z");
const ev = (kind: string, msAgo: number, extra: any = {}) =>
  ({ kind, ts: new Date(T0 - msAgo).toISOString(), seq: null, received_at: "", call_id: null, status: null, ...extra });
const base: SessionView = { events: [], liveness: { pidFreshMs: null, heartbeatFreshMs: null }, endedSeen: false };
const at = (v: Partial<SessionView>) => deriveStatus({ ...base, ...v }, T0);

test("confirmed needs_you: unresolved permission_request", () => {
  const s = at({ events: [ev("permission_request", 30_000, { call_id: "c1" })] });
  expect(s.status).toBe("needs_you"); expect(s.inferred).toBe(false);
});
test("denied/decided permission clears (tool_end same call_id)", () => {
  const s = at({ events: [ev("permission_request", 30_000, { call_id: "c1" }), ev("tool_end", 10_000, { call_id: "c1" })] });
  expect(s.status).not.toBe("needs_you");
});
test("ANY later activity clears an abandoned permission (implicit clear, logical order)", () => {
  const s = at({ events: [ev("permission_request", 60_000, { call_id: "c1" }), ev("user_prompt", 5_000)] });
  expect(s.status).not.toBe("needs_you");
});
test("LATE TAIL BACKFILL cannot clear newer live attention (logical order, not arrival)", () => {
  // permission at T-10s (live); backfilled user_prompt with OLDER ts arrives later
  const s = at({ events: [ev("permission_request", 10_000, { call_id: "c9" }), ev("user_prompt", 120_000)] });
  expect(s.status).toBe("needs_you");
});
test("notification needs_you + successor clear", () => {
  expect(at({ events: [ev("notification", 20_000, { name: "permission_prompt" })] }).status).toBe("needs_you");
  expect(at({ events: [ev("notification", 20_000, { name: "permission_prompt" }), ev("assistant_message", 1_000)] }).status).not.toBe("needs_you");
});
test("inferred needs_you: dangling tool_start waiting ≥5s (path-agnostic)", () => {
  const s = at({ events: [ev("tool_start", 6_000, { call_id: "t1" })] });
  expect(s.status).toBe("needs_you"); expect(s.inferred).toBe(true);
});
test("error burst (≥3 tool_end errors in 60s) and sticky-until-success", () => {
  const errs = [ev("tool_end", 30_000, { status: "error" }), ev("tool_end", 20_000, { status: "error" }), ev("tool_end", 10_000, { status: "error" })];
  expect(at({ events: errs }).status).toBe("error");
  expect(at({ events: [...errs, ev("tool_end", 1_000, { status: "ok" })] }).status).toBe("working");
});
test("PI heartbeat does NOT pin working: heartbeats excluded from activity → idle", () => {
  const s = at({ events: [ev("assistant_message", 120_000), ev("heartbeat", 1_000)],
                 liveness: { pidFreshMs: null, heartbeatFreshMs: 1_000 } });
  expect(s.status).toBe("idle");
});
test("working: activity within 60s", () => {
  expect(at({ events: [ev("tool_end", 5_000, { status: "ok" })] }).status).toBe("working");
});
test("idle: alive but silent >60s; also stop/turn_end + >60s silence", () => {
  expect(at({ events: [ev("user_prompt", 90_000)], liveness: { pidFreshMs: 2_000, heartbeatFreshMs: null } }).status).toBe("idle");
  expect(at({ events: [ev("stop", 90_000)] }).status).toBe("idle");
});
test("done: session_end seen, or liveness gone + silence >5min", () => {
  expect(at({ events: [ev("session_end", 1_000)], endedSeen: true }).status).toBe("done");
  expect(at({ events: [ev("assistant_message", 6 * 60_000)] }).status).toBe("done");
});
test("UNKNOWN (the §6.1 totality fix): no liveness, 60s–5min silence, non-terminal last kind", () => {
  const s = at({ events: [ev("assistant_message", 120_000)] });
  expect(s.status).toBe("unknown");
});
test("stale liveness (pid file 30s old) treated as NO liveness → unknown not idle", () => {
  const s = at({ events: [ev("assistant_message", 120_000)], liveness: { pidFreshMs: 30_000, heartbeatFreshMs: null } });
  expect(s.status).toBe("unknown");
});
test("attention_since sticky + no unconditional expiry; stale flag at 30min", () => {
  const s = at({ events: [ev("permission_request", 45 * 60_000, { call_id: "c1" })] });
  expect(s.status).toBe("needs_you");           // STILL surfaced after 45min (no expiry)
  expect(s.staleAttention).toBe(true);          // but flagged for de-emphasis
});
test("priority: needs_you > error > working", () => {
  const s = at({ events: [ev("permission_request", 5_000, { call_id: "c1" }),
                          ev("tool_end", 30_000, { status: "error" }), ev("tool_end", 20_000, { status: "error" }), ev("tool_end", 10_000, { status: "error" })] });
  expect(s.status).toBe("needs_you");
});
test("two unresolved permissions: attention anchors to the OLDEST wait", () => {
  const s = at({ events: [ev("permission_request", 45 * 60_000, { call_id: "old" }),
                          ev("permission_request", 5 * 60_000, { call_id: "new" })] });
  expect(s.status).toBe("needs_you");
  expect(s.attentionSinceTs).toBe(new Date(T0 - 45 * 60_000).toISOString());
  expect(s.staleAttention).toBe(true);
});
test("terminal API-error event → error; sticky unwindowed; cleared by later success", () => {
  expect(at({ events: [ev("error", 5_000)] }).status).toBe("error");
  expect(at({ events: [ev("error", 10 * 60_000)], liveness: { pidFreshMs: 2_000, heartbeatFreshMs: null } }).status).toBe("error");
  expect(at({ events: [ev("error", 60_000), ev("tool_end", 5_000, { status: "ok" })] }).status).toBe("working");
});
test("empty view (zero events, no liveness): done — pinned choice, see comment", () => {
  expect(at({ events: [] }).status).toBe("done");
});
test("agent_end is a terminal kind: does not pin working", () => {
  expect(at({ events: [ev("agent_end", 1_000)], endedSeen: true }).status).toBe("done");
});
test("permission_decision resolves a permission (same call_id)", () => {
  const s = at({ events: [ev("permission_request", 30_000, { call_id: "c1" }), ev("permission_decision", 10_000, { call_id: "c1" })] });
  expect(s.status).not.toBe("needs_you");
});
test("resumed session: activity logically after an end event revives working over done", () => {
  const s = at({ events: [ev("session_end", 70_000), ev("user_prompt", 5_000)], endedSeen: true });
  expect(s.status).toBe("working");
});
test("competing dangling tool_starts: inferred anchors to the NEWEST (LAST_ACTIVITY semantics — deliberately asymmetric with confirmed's oldest anchor)", () => {
  const s = at({ events: [ev("tool_start", 60_000, { call_id: "a" }), ev("tool_start", 8_000, { call_id: "b" })] });
  expect(s.status).toBe("needs_you"); expect(s.inferred).toBe(true);
  expect(s.attentionSinceTs).toBe(new Date(T0 - 8_000).toISOString());
});
