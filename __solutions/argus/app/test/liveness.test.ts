import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { Liveness } from "../src/liveness";
import { Derive } from "../src/derive";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

test("Liveness.pidFreshMs: age since feed; null when never fed", () => {
  const lv = new Liveness();
  expect(lv.pidFreshMs("s1", 10_000)).toBeNull();
  lv.feed("s1", 9_000);
  expect(lv.pidFreshMs("s1", 10_000)).toBe(1_000);
  lv.feed("s1", 9_500); // newest wins
  expect(lv.pidFreshMs("s1", 10_000)).toBe(500);
  lv.feed("s1", 8_000); // stale feed never regresses freshness
  expect(lv.pidFreshMs("s1", 10_000)).toBe(500);
});

test("derive with fresh pid liveness: quiet-but-alive session is idle, not done/unknown", () => {
  const db = tmpDb();
  const lv = new Liveness();
  const now = Date.parse("2026-06-10T12:00:00.000Z");
  const derive = new Derive(db, () => now, (sid) => lv.pidFreshMs(sid, now));
  db.raw.transaction(() => {
    ingestWithElection(db, EnvelopeSchema.parse({ source: "cc", session_id: "s1", kind: "user_prompt", ts: "2026-06-10T11:50:00.000Z" })); // 10 min silent
  })();
  lv.feed("s1", now - 2_000); // pid fresh 2s ago
  derive.onInsert(["s1"]);
  let s = db.raw.query("SELECT status FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.status).toBe("idle");
  // stale pid (>10s, §6.1 stale-liveness rule) + >5min silence → done (verified via status.ts line 80)
  const derive2 = new Derive(db, () => now, (sid) => lv.pidFreshMs(sid, now + 60_000)); // pid now 62s stale → no liveness (§6.1)
  derive2.sweep();
  s = db.raw.query("SELECT status FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.status).toBe("done");  // PIN: 62s-stale pid (>10s PID_FRESH) → not alive; 11min silence > 5min DONE_SIL → done
});
