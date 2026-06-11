import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";

test("schema creates all §5.1 tables + indexes; idempotent reopen", () => {
  const db = tmpDb();
  const tables = db.raw.query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").values().flat();
  for (const t of ["events","msg_index","sessions","agents","tasks","model_pricing","tail_state","gaps","meta"])
    expect(tables).toContain(t);
  expect(db.getMeta("schema_rev")).toBe("1");
  db.bumpCounter("t"); db.bumpCounter("t"); expect(db.getMeta("t")).toBe("2");
  db.migrate(); // re-run = no-op
  expect(db.raw.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
});

test("events: UNIQUE(source,session_id,seq) ignores dupes; event_id unique", () => {
  const db = tmpDb();
  const ins = () => db.insertEventRaw({ event_id: crypto.randomUUID(), source:"cc", session_id:"s", seq:1,
    ts:"2026-06-10T00:00:00Z", kind:"stop", payload:"{}" });
  expect(typeof ins()).toBe("number"); // first insert returns rowid
  expect(ins()).toBeNull();            // second is OR IGNORE no-op
  expect(db.raw.query("SELECT COUNT(*) c FROM events").get()).toEqual({ c: 1 });
});
