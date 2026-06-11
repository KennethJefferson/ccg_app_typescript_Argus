import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { Derive } from "../src/derive";
import { EnvelopeSchema } from "../src/types";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
function rig() {
  const db = tmpDb();
  const d = new Derive(db, () => NOW);
  const w = new Writer(db, { flushMs: 1, onFlush: (r) => d.onInsert(r.sessionIds) });
  return { db, d, w };
}
const eAt = (msAgo: number, over: any = {}) =>
  EnvelopeSchema.parse(mkEnv({ ts: new Date(NOW - msAgo).toISOString(), ...over }));

test("session row upserted with status, totals, last_event_at; session_version bumps on change only", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message",
    usage: { input: 100, output: 50, cache_read: 200, cache_write: 0, cost_usd: 0.05, cost_source: "computed" },
    model: "claude-fable-5", payload: { message: { id: "m1" } } }));
  await w.flushNow();
  let s = db.raw.query("SELECT * FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.status).toBe("working"); expect(s.tok_in).toBe(100); expect(s.cost_usd).toBe(0.05);
  expect(s.model_last).toBe("claude-fable-5"); expect(s.session_version).toBe(1);
  d.sweep();                                          // nothing changed → no bump
  s = db.raw.query("SELECT session_version v FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.v).toBe(1);
});
test("totals aggregate ONLY elected rows (quarantined usage excluded)", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", payload: {},   // unkeyed + usage → quarantined
    usage: { input: 999, output: 0, cache_read: 0, cache_write: 0, cost_usd: 9.99, cost_source: "computed" } }));
  await w.flushNow();
  const s = db.raw.query("SELECT tok_in, cost_usd FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.tok_in).toBe(0); expect(s.cost_usd ?? 0).toBe(0);
});
test("context gauge: latest assistant usage = input+cache_read+cache_write; window from model map (§6.2)", async () => {
  const { db, w } = rig();
  db.raw.run("INSERT INTO model_pricing(pattern, provider, match_kind, context_window) VALUES ('claude-fable-5','anthropic','exact',200000)");
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", model: "claude-fable-5", payload: { message: { id: "m1" } },
    usage: { input: 50_000, output: 1, cache_read: 100_000, cache_write: 10_000, cost_usd: null, cost_source: null } }));
  await w.flushNow();
  const s = db.raw.query("SELECT context_used, context_window, context_pct FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.context_used).toBe(160_000); expect(s.context_window).toBe(200_000); expect(s.context_pct).toBeCloseTo(0.8);
});
test("[1m] model suffix → 1,000,000 window; unknown model → 200,000 default", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", model: "claude-fable-5[1m]", payload: { message: { id: "m2" } },
    usage: { input: 1, output: 0, cache_read: 0, cache_write: 0, cost_usd: null, cost_source: null } }));
  await w.flushNow();
  const s = db.raw.query("SELECT context_window FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.context_window).toBe(1_000_000);
});
test("sweep flips working→idle/unknown as time passes (status recompute + version bump)", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "user_prompt" }));
  await w.flushNow();
  const v1 = (db.raw.query("SELECT session_version v FROM sessions").get() as any).v;
  const later = new Derive(db, () => NOW + 10 * 60_000);   // 10min later
  later.sweep();
  const s = db.raw.query("SELECT status, session_version v FROM sessions").get() as any;
  expect(s.status).toBe("done");                            // no liveness, >5min silence
  expect(s.v).toBe(v1 + 1);
});
test("session identity columns populate from events; empty values never clobber", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "user_prompt", source_app: "alpha", cwd: "C:/p/alpha" }));
  await w.flushNow();
  let s = db.raw.query("SELECT source, source_app, cwd FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.source).toBe("cc"); expect(s.source_app).toBe("alpha"); expect(s.cwd).toBe("C:/p/alpha");
  w.enqueue(eAt(1_000, { seq: 2, kind: "stop" }));               // defaults: source_app "", cwd ""
  await w.flushNow();
  s = db.raw.query("SELECT source_app, cwd FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.source_app).toBe("alpha"); expect(s.cwd).toBe("C:/p/alpha");
});
test("sticky attention_since pins to the OLDEST across recomputes (§8.2 ordering token)", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(40 * 60_000, { seq: 1, kind: "permission_request", payload: { call_id: "c1" } }));
  await w.flushNow();
  const a1 = (db.raw.query("SELECT attention_since a FROM sessions").get() as any).a;
  w.enqueue(eAt(5_000, { seq: 2, kind: "permission_request", payload: { call_id: "c2" } }));
  await w.flushNow();
  const s = db.raw.query("SELECT attention_since a, status FROM sessions").get() as any;
  expect(s.status).toBe("needs_you");
  expect(s.a).toBe(a1);                                          // sticky, not advanced
});
test("status_changed_at advances only on status change", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "user_prompt" }));
  await w.flushNow();
  const t1 = (db.raw.query("SELECT status_changed_at t FROM sessions").get() as any).t;
  w.enqueue(eAt(4_000, { seq: 2, kind: "assistant_message", payload: { message: { id: "m9" } } }));
  await w.flushNow();                                            // still working
  expect((db.raw.query("SELECT status_changed_at t FROM sessions").get() as any).t).toBe(t1);
});
test("sweep creates session rows for orphaned events", async () => {
  const { db, d } = rig();
  const { ingestWithElection } = await import("../src/election");
  db.raw.transaction(() => {
    ingestWithElection(db, eAt(5_000, { seq: 1, kind: "user_prompt", session_id: "orphan" }));
  })();
  expect(db.raw.query("SELECT COUNT(*) c FROM sessions").get()).toEqual({ c: 0 });
  d.sweep();
  expect((db.raw.query("SELECT session_id FROM sessions").get() as any).session_id).toBe("orphan");
});
test("ended_at populates from session_end ts", async () => {
  const { db, w } = rig();
  const endTs = new Date(NOW - 2_000).toISOString();
  w.enqueue(eAt(2_000, { seq: 1, kind: "session_end", ts: endTs }));
  await w.flushNow();
  const s = db.raw.query("SELECT status, ended_at FROM sessions").get() as any;
  expect(s.status).toBe("done"); expect(s.ended_at).toBe(endTs);
});
test("unknown model falls back to 200k window", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", model: "mystery-9000", payload: { message: { id: "mm" } },
    usage: { input: 100_000, output: 0, cache_read: 0, cache_write: 0, cost_usd: null, cost_source: null } }));
  await w.flushNow();
  expect((db.raw.query("SELECT context_window w FROM sessions").get() as any).w).toBe(200_000);
});
