import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { SeqTracker } from "../src/seq-gaps";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

const ins = (db: any, seq: number, ts: string) => {
  let id: number | null = null;
  db.raw.transaction(() => {
    id = ingestWithElection(db, EnvelopeSchema.parse({ source: "pi", session_id: "p1", kind: "turn_start", seq, ts, ingest_path: "ext" }));
  })();
  return id!;
};

test("contiguous seq → no gap; hole → one gap row; epoch reset (seq drops) → no gap", () => {
  const db = tmpDb();
  const tr = new SeqTracker(db);
  tr.noteBatch([ins(db, 1, "2026-06-10T01:00:00Z"), ins(db, 2, "2026-06-10T01:00:01Z")]);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps").get() as any).c).toBe(0);
  tr.noteBatch([ins(db, 7, "2026-06-10T01:00:05Z")]);     // hole: 3..6 lost (ring overflow)
  const gaps = db.raw.query("SELECT * FROM gaps WHERE reason='pi_seq_hole'").all() as any[];
  expect(gaps.length).toBe(1);
  expect(gaps[0].session_id).toBe("p1");
  expect(gaps[0].source).toBe("pi");
  tr.noteBatch([ins(db, 1, "2026-06-10T02:00:00Z")]);     // extension restart: new epoch
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='pi_seq_hole'").get() as any).c).toBe(1);
});

test("tracker lazy-inits from DB max(seq) after a server restart", () => {
  const db = tmpDb();
  ins(db, 1, "2026-06-10T01:00:00Z"); ins(db, 2, "2026-06-10T01:00:01Z");
  const tr = new SeqTracker(db);                           // fresh instance, no in-memory state
  tr.noteBatch([ins(db, 9, "2026-06-10T01:01:00Z")]);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='pi_seq_hole'").get() as any).c).toBe(1);
});

test("lazy-init from_ts is the ts OF the max-seq row, not an independent MAX(ts)", () => {
  const db = tmpDb();
  // seq order and ts order DIVERGE (out-of-order ring replay): seq=3 lands ts 01:01,
  // but a later-arriving seq=2 carries a LATER ts 01:03. Independent MAX(seq)/MAX(ts)
  // would pick seq=3 but ts 01:03 (from the seq=2 row) → wrong from_ts.
  ins(db, 1, "2026-06-10T01:00:00Z");
  ins(db, 3, "2026-06-10T01:01:00Z");
  ins(db, 2, "2026-06-10T01:03:00Z");
  const tr = new SeqTracker(db);                           // fresh: must lazy-init from DB
  tr.noteBatch([ins(db, 10, "2026-06-10T01:05:00Z")]);     // hole: prev=seq3, 10 > 3+1
  const gaps = db.raw.query("SELECT * FROM gaps WHERE reason='pi_seq_hole'").all() as any[];
  expect(gaps.length).toBe(1);
  expect(gaps[0].from_ts).toBe("2026-06-10T01:01:00Z");   // ts of seq=3 (max-seq), NOT 01:03 of seq=2
});
