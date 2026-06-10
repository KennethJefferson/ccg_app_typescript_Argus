import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { pruneOldEvents } from "../src/prune";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema, type Envelope } from "../src/types";

const OLD = "2026-06-01T10:00:00.000Z";
const RECENT = "2026-06-09T10:00:00.000Z";
const CUTOFF = "2026-06-05T00:00:00.000Z";

const env = (over: Record<string, unknown>): Envelope =>
  EnvelopeSchema.parse({
    source: "cc", session_id: "s", kind: "assistant_message", ts: OLD, payload: {}, ...over,
  });

test("pruneOldEvents: deletes old, drops dead index rows, re-elects survivor, keeps sessions (§5.4)", () => {
  const db = tmpDb();

  // nat_key A: OLD elected tail (usage-bearing) + RECENT usage-less push.
  const tailA = env({
    session_id: "sA", payload: { message: { id: "mA" } }, ingest_path: "tail",
    usage: { input: 10, output: 5, cache_read: 0, cache_write: 0 },
  });
  const pushA = env({
    session_id: "sA", payload: { message: { id: "mA" } }, ingest_path: "hook", ts: RECENT,
  });
  ingestWithElection(db, tailA);
  ingestWithElection(db, pushA);
  // OLD unkeyed event (self-elected, no msg_index row).
  ingestWithElection(db, env({ session_id: "sB", kind: "user_prompt" }));
  // nat_key C: single OLD keyed member — its index row must die with it.
  ingestWithElection(db, env({ session_id: "sC", payload: { message: { id: "mC" } } }));

  for (const s of ["sA", "sB", "sC"]) {
    db.raw.run(
      "INSERT INTO sessions (session_id, status, session_version) VALUES (?, 'working', 1)", [s]);
  }

  // Sanity: the usage-bearing tail is A's elected member before the prune.
  const before = db.raw.query<{ elected_event_id: string }, []>(
    "SELECT elected_event_id FROM msg_index WHERE session_id = 'sA'").get();
  expect(before?.elected_event_id).toBe(tailA.event_id);

  const r = pruneOldEvents(db, CUTOFF);
  expect(r).toEqual({ events_deleted: 3, msg_index_deleted: 1, reelected: 1 });

  // Survivor re-elected: the recent push is now elected=1 ...
  const survivor = db.raw.query<{ elected: number }, [string]>(
    "SELECT elected FROM events WHERE event_id = ?").get(pushA.event_id);
  expect(survivor?.elected).toBe(1);
  // ... and the index row repointed to it.
  const after = db.raw.query<{ elected_event_id: string }, []>(
    "SELECT elected_event_id FROM msg_index WHERE session_id = 'sA'").get();
  expect(after?.elected_event_id).toBe(pushA.event_id);

  // Only events survive the cutoff; sessions rows are KEPT per §5.4.
  const left = db.raw.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM events").get();
  expect(left?.n).toBe(1);
  const sess = db.raw.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sessions").get();
  expect(sess?.n).toBe(3);
});
