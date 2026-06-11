import { test, expect } from "bun:test";
import { SseHub, frame } from "../src/sse";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { EnvelopeSchema } from "../src/types";

test("frame(): SSE wire format with event name + id + data", () => {
  expect(frame("argus.event", "42", { a: 1 })).toBe("event: argus.event\nid: 42\ndata: {\"a\":1}\n\n");
});
test("hello carries max_rowid, server_run_id; reset=true when cursor < oldest retained or run changed", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  for (let i = 1; i <= 3; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  const hub = new SseHub(db, "run-A");
  expect(hub.helloFor(null).reset).toBe(false);
  expect(hub.helloFor(null).max_rowid).toBe(3);
  expect(hub.helloFor("2").reset).toBe(false);                  // valid resume
  db.raw.run("DELETE FROM events WHERE id <= 2");               // prune
  expect(hub.helloFor("1").reset).toBe(true);                   // cursor below oldest retained
  expect(new SseHub(db, "run-B").helloFor("3", "run-A").reset).toBe(true);  // server restarted
});
test("replaySince pages events after a rowid", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  for (let i = 1; i <= 5; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  const hub = new SseHub(db, "r");
  expect(hub.replaySince(2, 2).map(r => r.id)).toEqual([3, 4]); // limit respected
});
test("session frame id = s:<sid>:<version> (never a rowid)", () => {
  const hub = new SseHub(tmpDb(), "r");
  const f = hub.sessionFrame({ session_id: "abc", session_version: 7, status: "working" } as any);
  expect(f).toContain("event: argus.session\nid: s:abc:7\n");
});
test("slow client: buffered bytes over cap → kill flag", () => {
  const hub = new SseHub(tmpDb(), "r", { maxClientBuffer: 10 });
  const c = hub.addClient({ write: () => false /* always backpressured */, close: () => {} } as any);
  hub.pushToClient(c, "x".repeat(50));
  expect(c.dead).toBe(true);
  // decay, not reset: false(50k)×3 then true(1k) → 149k still accrued (one success ≠ full drain)
  const hub2 = new SseHub(tmpDb(), "r");                        // default 1MB cap
  const acks = [false, false, false, true];
  const c2 = hub2.addClient({ write: () => acks.shift()!, close: () => {} } as any);
  for (const n of [50_000, 50_000, 50_000, 1_000]) hub2.pushToClient(c2, "y".repeat(n));
  expect(c2.buffered).toBe(149_000);
});
test("helloFor: garbage/non-decimal cursors reset; empty table + cursor resets; boundary n=oldest-1 valid", async () => {
  const db = tmpDb();
  const hub0 = new SseHub(db, "r");
  expect(hub0.helloFor("5").reset).toBe(true);                  // empty table + cursor
  const w = new Writer(db, { flushMs: 1 });
  for (let i = 1; i <= 3; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  const hub = new SseHub(db, "r");
  for (const bad of ["abc", "", "2.5", "1e3", "+2", "-1"]) expect(hub.helloFor(bad).reset).toBe(true);
  expect(hub.helloFor("0").reset).toBe(false);                  // n = oldest-1 → gapless, valid
});
test("broadcast survives a throwing sink: healthy clients receive, thrower reaped", () => {
  const hub = new SseHub(tmpDb(), "r");
  const got: string[] = [];
  const good = (tag: string) => ({ write: (t: string) => { got.push(tag); return true; }, close: () => {} });
  hub.addClient(good("g1") as any);
  const bad = hub.addClient({ write: () => { throw new Error("EPIPE"); }, close: () => {} } as any);
  hub.addClient(good("g2") as any);
  hub.broadcastEvents([{ id: 1, kind: "stop", payload: "{}" } as any]);
  expect(got).toEqual(["g1", "g2"]);
  expect(bad.dead).toBe(true);
  expect(hub.clients()).toBe(2);
});
