import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { recordGap, detectRestartGap, openGaps } from "../src/gaps";

test("recordGap persists + emits a synthesized gap event row", () => {
  const db = tmpDb();
  recordGap(db, { source: "cc", session_id: null, from_ts: "2026-06-10T01:00:00Z", to_ts: "2026-06-10T01:05:00Z",
                  reason: "collector_down", kinds_possibly_lost: ["permission_request","notification"] });
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps").get() as any).c).toBe(1);
  const ev = db.raw.query("SELECT kind, source FROM events WHERE kind='gap'").get() as any;
  expect(ev).toBeTruthy();
});
test("detectRestartGap: meta.last_alive_at older than threshold → gap on boot; fresh → none", () => {
  const db = tmpDb();
  const now = Date.parse("2026-06-10T12:00:00Z");
  db.setMeta("last_alive_at", new Date(now - 10 * 60_000).toISOString());   // 10min dark
  expect(detectRestartGap(db, now, 60_000)).toBe(true);
  expect((db.raw.query("SELECT reason FROM gaps").get() as any).reason).toBe("collector_down");
  const db2 = tmpDb();
  db2.setMeta("last_alive_at", new Date(now - 5_000).toISOString());
  expect(detectRestartGap(db2, now, 60_000)).toBe(false);
  db.setMeta("last_alive_at", "garbage");
  expect(detectRestartGap(db, now, 60_000)).toBe(false);
});
test("openGaps lists for Status/API", () => {
  const db = tmpDb();
  recordGap(db, { source: "pi", session_id: null, from_ts: "a", to_ts: "b", reason: "backpressure", kinds_possibly_lost: [] });
  expect(openGaps(db).length).toBe(1);
});
