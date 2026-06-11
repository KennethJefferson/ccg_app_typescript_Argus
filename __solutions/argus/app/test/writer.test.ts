import { test as t, expect as e } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";
t("enqueue → flush batches in one txn; onFlush reports rowids + sessions", async () => {
  const db = tmpDb(); const seen: number[] = [];
  const w = new Writer(db, { maxBatch: 200, flushMs: 5, onFlush: (r) => seen.push(...r.rowids) });
  for (let i = 1; i <= 5; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  e(seen.length).toBe(5);
  e((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(5);
});
t("two-tier backpressure: accepts under limits, rejects over depth OR bytes (§5.2)", () => {
  const db = tmpDb();
  const w = new Writer(db, { maxQueue: 3, maxQueueBytes: 10_000_000 });
  for (let i = 1; i <= 3; i++) e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })))).toBe(true);
  e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 4, kind: "stop" })))).toBe(false);   // depth
  const w2 = new Writer(db, { maxQueue: 1000, maxQueueBytes: 10 });
  e(w2.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 9, kind: "stop" })))).toBe(false);  // bytes
});

t("outer transaction rollback undoes ingests, elections, and counters (savepoint contract)", () => {
  const db = tmpDb();
  try {
    db.raw.transaction(() => {
      ingestWithElection(db, EnvelopeSchema.parse(mkEnv({ seq: 1, kind: "assistant_message", payload: { message: { id: "mx" } } })));
      throw new Error("abort");
    })();
  } catch {}
  e((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(0);
  e((db.raw.query("SELECT COUNT(*) c FROM msg_index").get() as any).c).toBe(0);
});

t("transaction failure requeues batch in order, restores bytes, retries exactly once", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 999999 });
  for (let i = 1; i <= 3; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  const bytesBefore = w.bytes();
  const realTx = db.raw.transaction.bind(db.raw);
  let failed = false;
  (db.raw as any).transaction = (fn: any) => { if (!failed) { failed = true; return () => { throw new Error("disk gremlin"); }; } return realTx(fn); };
  await e(w.flushNow()).rejects.toThrow("disk gremlin");
  e(w.depth()).toBe(3); e(w.bytes()).toBe(bytesBefore); e(w.lastFlushError?.message).toContain("disk gremlin");
  await w.flushNow();
  const rows = db.raw.query("SELECT seq FROM events ORDER BY id").all() as any[];
  e(rows.map(r => r.seq)).toEqual([1, 2, 3]);
  e(w.depth()).toBe(0); e(w.bytes()).toBe(0);
});

t("flush timer fires on its own: row lands without flushNow", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 10 });
  w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 1, kind: "stop" })));
  const count = () => (db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c as number;
  const deadline = Date.now() + 2000;
  while (count() < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
  e(count()).toBe(1);
  e(w.depth()).toBe(0);
  w.close();
});

t("poison event rolls back alone, bumps ingest_failed_events, batch survives", async () => {
  const db = tmpDb();
  const w = new Writer(db);
  e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 1, kind: "stop" })))).toBe(true);
  const poison = { ...EnvelopeSchema.parse(mkEnv({ seq: 2, kind: "stop" })), usage: undefined } as any;
  e(w.enqueue(poison)).toBe(true);                       // passes admission, explodes in rowOf()
  e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 3, kind: "stop" })))).toBe(true);
  await w.flushNow();
  e((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(2);
  e(Number(db.getMeta("ingest_failed_events"))).toBe(1);
  e(w.depth()).toBe(0);
  e(w.bytes()).toBe(0);
});
