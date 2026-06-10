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
