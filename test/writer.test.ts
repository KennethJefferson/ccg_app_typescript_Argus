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
