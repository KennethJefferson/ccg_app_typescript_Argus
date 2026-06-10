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
  const c = hub.addClient({ write: () => false /* always backpressured */, close: () => {} } as any, null);
  hub.pushToClient(c, "x".repeat(50));
  expect(c.dead).toBe(true);
});
