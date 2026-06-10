import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { natKeyOf, ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

const cc = (over: any) => EnvelopeSchema.parse(mkEnv({ kind:"assistant_message", ...over }));

test("natKeyOf: 40-hex sha1, deterministic, id/source-sensitive; pi responseId precedence; null when absent", () => {
  const k1 = natKeyOf(cc({ payload:{ message:{ id:"m1" } } }));
  expect(k1).toMatch(/^[0-9a-f]{40}$/);
  expect(k1).toBe(natKeyOf(cc({ payload:{ message:{ id:"m1" } } })));
  expect(k1).not.toBe(natKeyOf(cc({ payload:{ message:{ id:"m2" } } })));
  expect(k1).not.toBe(natKeyOf(cc({ session_id:"OTHER", payload:{ message:{ id:"m1" } } })));
  const pi = natKeyOf(cc({ source:"pi", payload:{ responseId:"r1", id:"i1" } }));
  expect(pi).toBe(natKeyOf(cc({ source:"pi", payload:{ responseId:"r1", id:"ZZZ" } })));  // responseId wins over id
  expect(natKeyOf(cc({ source:"pi", payload:{ id:"i1" } }))).toMatch(/^[0-9a-f]{40}$/);
  expect(natKeyOf(cc({ payload:{} }))).toBeNull();
});

function elected(db: any) {
  return db.raw.query("SELECT event_id, elected, cost_usd FROM events ORDER BY id").all();
}

test("push-first then tail: tail (usage-bearing) wins; push demoted; totals not doubled", () => {
  const db = tmpDb();
  const push = cc({ ingest_path:"hook", seq:1, payload:{ message:{ id:"m1" } } });            // no usage
  const tail = cc({ ingest_path:"tail", seq:null, payload:{ message:{ id:"m1" } },
                    usage:{ input:100, output:5, cache_read:0, cache_write:0, cost_usd:0.02, cost_source:"computed" } });
  ingestWithElection(db, push); ingestWithElection(db, tail);
  const rows = elected(db);
  expect(rows.filter((r:any) => r.elected === 1).length).toBe(1);
  expect(rows.find((r:any) => r.elected === 1)!.cost_usd).toBe(0.02);
});

test("tail-first then push converges to the SAME winner (order independence)", () => {
  const a = tmpDb(); const b = tmpDb();
  const push = cc({ ingest_path:"hook", seq:1, payload:{ message:{ id:"m1" } } });
  const tail = cc({ ingest_path:"tail", payload:{ message:{ id:"m1" } }, usage:{ input:1, output:1, cache_read:0, cache_write:0, cost_usd:0.01, cost_source:"computed" } });
  ingestWithElection(a, push); ingestWithElection(a, structuredClone(tail));
  ingestWithElection(b, structuredClone(tail)); ingestWithElection(b, push);
  const win = (db:any) => db.raw.query("SELECT event_id FROM events WHERE elected=1").get().event_id;
  expect(win(a)).toBe(win(b));
});

test("both usage-less: push elected over tail; single member elected immediately", () => {
  const db = tmpDb();
  const tail = cc({ ingest_path:"tail", payload:{ message:{ id:"m2" } } });
  ingestWithElection(db, tail);
  expect(elected(db)[0].elected).toBe(1);                                   // lone member counts
  ingestWithElection(db, cc({ ingest_path:"hook", seq:2, payload:{ message:{ id:"m2" } } }));
  const rows = db.raw.query("SELECT ingest_path, elected FROM events ORDER BY id").all() as any[];
  expect(rows.find(r => r.ingest_path === "hook")!.elected).toBe(1);        // push wins, tail demoted
  expect(rows.find(r => r.ingest_path === "tail")!.elected).toBe(0);
});

test("unkeyed usage row is QUARANTINED (elected=0) and counted in meta (§5.3)", () => {
  const db = tmpDb();
  ingestWithElection(db, cc({ payload:{}, usage:{ input:9, output:9, cache_read:0, cache_write:0, cost_usd:9, cost_source:"computed" } }));
  expect(elected(db)[0].elected).toBe(0);
  expect(Number(db.getMeta("unkeyed_usage_rows"))).toBe(1);
});

test("unkeyed NON-usage row is elected (it's the only representation; counts aren't money)", () => {
  const db = tmpDb();
  ingestWithElection(db, cc({ kind:"stop", payload:{} }));
  expect(elected(db)[0].elected).toBe(1);
});

test("cost-only usage (zero tokens) is usage-bearing: beats token-less push; quarantined when unkeyed", () => {
  const db = tmpDb();
  ingestWithElection(db, cc({ ingest_path:"hook", seq:1, payload:{ message:{ id:"mc" } } }));
  ingestWithElection(db, cc({ ingest_path:"tail", payload:{ message:{ id:"mc" } },
    usage:{ input:0, output:0, cache_read:0, cache_write:0, cost_usd:0.05, cost_source:"reported" } }));
  const rows = db.raw.query("SELECT ingest_path, elected FROM events ORDER BY id").all() as any[];
  expect(rows.find(r => r.ingest_path === "tail")!.elected).toBe(1);
  expect(rows.find(r => r.ingest_path === "hook")!.elected).toBe(0);
  ingestWithElection(db, cc({ payload:{}, usage:{ input:0, output:0, cache_read:0, cache_write:0, cost_usd:0.01, cost_source:"reported" } }));
  expect(Number(db.getMeta("unkeyed_usage_rows"))).toBe(1);
});

test("replay of same push (source,session,seq) is a no-op", () => {
  const db = tmpDb();
  const e = cc({ seq: 7, payload:{ message:{ id:"m3" } } });
  ingestWithElection(db, e); ingestWithElection(db, structuredClone(e));
  expect(db.raw.query("SELECT COUNT(*) c FROM events").get()).toEqual({ c: 1 });
});
