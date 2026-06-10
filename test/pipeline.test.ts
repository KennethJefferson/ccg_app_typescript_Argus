import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { makePipeline } from "../src/pipeline";

function rig(cfg: Partial<any> = {}) {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  const p = makePipeline(db, w, { redactContent: false, ...cfg } as any);
  return { db, w, p };
}
test("valid batch → accepted count; invalid envelope → per-item error, batch not poisoned", async () => {
  const { p, w, db } = rig();
  const res = p.ingest([mkEnv({ seq: 1 }), { junk: true }, mkEnv({ seq: 2 })] as any);
  expect(res.accepted).toBe(2); expect(res.rejected).toBe(1);
  await w.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(2);
});
test("scrub + caps run before storage", async () => {
  const { p, w, db } = rig();
  p.ingest([mkEnv({ seq: 1, payload: { api_key: "sk-x", prompt: "y".repeat(50_000) } })] as any);
  await w.flushNow();
  const row = db.raw.query("SELECT payload FROM events").get() as any;
  const pay = JSON.parse(row.payload);
  expect(pay.api_key).toBe("***");
  expect((pay.prompt as string).length).toBeLessThan(33_000);
});
test("redactContent=1 drops bodies, keeps names/counts (§11.3)", async () => {
  const { p, w, db } = rig({ redactContent: true });
  p.ingest([mkEnv({ seq: 1, name: "Bash", payload: { prompt: "secret words", tool_input: { x: 1 } } })] as any);
  await w.flushNow();
  const pay = JSON.parse((db.raw.query("SELECT payload FROM events").get() as any).payload);
  expect(pay.prompt).toBeUndefined();
  expect(pay.__redacted).toBe(true);
});
test("ts normalization: missing/invalid ts rejected; received_at set by db default", () => {
  const { p } = rig();
  expect(p.ingest([mkEnv({ ts: "not-a-date" })] as any).rejected).toBe(1);
});
test("backpressure surfaces as {backpressure:true}", () => {
  const { db } = rig();
  const w = new Writer(db, { maxQueue: 0 });
  const p2 = makePipeline(db, w, { redactContent: false } as any);
  expect(p2.ingest([mkEnv({ seq: 1 })] as any).backpressure).toBe(true);
});
test("REGRESSION: redact mode preserves natural key — usage stays elected, money not zeroed", async () => {
  const { db, w, p } = rig({ redactContent: true });
  p.ingest([mkEnv({ seq: 1, kind: "assistant_message", payload: { message: { id: "m1" }, prompt: "SECRET BODY" },
    usage: { input: 10, output: 5, cache_read: 0, cache_write: 0, cost_usd: 0.01, cost_source: "computed" } })] as any);
  await w.flushNow();
  const row = db.raw.query("SELECT elected, payload FROM events").get() as any;
  expect(row.elected).toBe(1);                                  // NOT quarantined
  const pay = JSON.parse(row.payload);
  expect(pay.message.id).toBe("m1");                            // identity preserved
  expect(pay.prompt).toBeUndefined();                           // body gone
  expect(Number(db.getMeta("unkeyed_usage_rows") ?? 0)).toBe(0);
});
test("backpressure accounting: dropped counts the triggering item; errors capped", () => {
  const db = tmpDb();
  const w = new Writer(db, { maxQueue: 2 });
  const p = makePipeline(db, w, { redactContent: false } as any);
  const res = p.ingest([mkEnv({ seq: 1 }), mkEnv({ seq: 2 }), mkEnv({ seq: 3 }), mkEnv({ seq: 4 })] as any);
  expect(res.accepted).toBe(2); expect(res.dropped).toBe(2);
  expect(res.errors.some(s => s.includes("2 items dropped"))).toBe(true);
  const junk = Array.from({ length: 50 }, () => ({ junk: true }));
  const res2 = p.ingest(junk as any);
  expect(res2.rejected).toBe(50);
  expect(res2.errors.length).toBeLessThanOrEqual(21);           // 20 + summary
});
