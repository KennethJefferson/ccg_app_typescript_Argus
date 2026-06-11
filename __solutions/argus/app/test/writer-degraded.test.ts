import { describe, test, expect } from "bun:test";
import { openDb, type ArgusDb } from "../src/db";
import { Writer } from "../src/writer";
import type { Envelope } from "../src/types";

function ccEnv(id: string): Envelope {
  return { source: "cc", session_id: id, ts: new Date().toISOString(), kind: "user_prompt",
    name: "", cwd: "/x", source_app: "x", payload: {}, ingest_path: "hook" } as unknown as Envelope;
}

describe("writer degraded read-only mode (§10.4)", () => {
  test("a SQLITE_FULL flush failure latches degraded=true; healthy writer is degraded=false", () => {
    const db = openDb(":memory:");
    const w = new Writer(db, { flushMs: 5 });
    expect(w.degraded).toBe(false);

    // Simulate a disk-full transaction failure: stub db.raw.transaction to return
    // a function that throws a SQLITE_FULL-shaped error on the next flush.
    (db.raw as any).transaction = () => () => { const e: any = new Error("database or disk is full"); e.code = "SQLITE_FULL"; throw e; };

    w.enqueue(ccEnv("s1"));
    try { (w as any).flush(); } catch { /* flush() rethrows the txn error (writer contract) */ }

    expect(w.degraded).toBe(true);
    expect(w.lastFlushError?.message).toContain("disk is full");
    db.raw.close();
  });

  test("a non-disk-full flush failure does NOT latch degraded (transient), but IS recorded", () => {
    const db = openDb(":memory:");
    const w = new Writer(db, { flushMs: 5 });
    (db.raw as any).transaction = () => () => { throw new Error("some other transient error"); };
    w.enqueue(ccEnv("s2"));
    try { (w as any).flush(); } catch { /* expected */ }
    expect(w.degraded).toBe(false);
    expect(w.lastFlushError).not.toBeNull();
    db.raw.close();
  });

  test("a bare SQLITE_IOERR (transient I/O, not disk-full) does NOT latch degraded", () => {
    const db = openDb(":memory:");
    const w = new Writer(db, { flushMs: 5 });
    (db.raw as any).transaction = () => () => { const e: any = new Error("disk I/O error"); e.code = "SQLITE_IOERR"; throw e; };
    w.enqueue(ccEnv("s3"));
    try { (w as any).flush(); } catch { /* expected */ }
    expect(w.degraded).toBe(false);     // transient IOERR must not wedge ingest
    expect(w.lastFlushError).not.toBeNull();
    db.raw.close();
  });
});
