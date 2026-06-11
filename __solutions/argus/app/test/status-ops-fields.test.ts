import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { openDb, type ArgusDb } from "../src/db";
import { buildApp, type ArgusApp } from "../src/api";
import { projectedDaysToLimit } from "../src/disk";

// Fixed clock for handlers under test → the 7d window is now-7d.
const NOW_MS = 1_700_000_000_000; // 2023-11-14T22:13:20.000Z
const INSIDE_DAY_A = "2023-11-12T08:00:00.000Z"; // within 7d window
const INSIDE_DAY_B = "2023-11-13T08:00:00.000Z"; // within 7d window, DISTINCT day
const OLD_TS = "2023-01-01T00:00:00.000Z";        // far outside the 7d window

/** Minimal elected event row keyed by ts; event_id + payload are NOT NULL. */
function seedEvent(db: ArgusDb, eventId: string, ts: string): void {
  db.insertEventRaw({ event_id: eventId, ts, kind: "user_prompt", elected: 1, payload: "{}" });
}

let db: ArgusDb; let app: ArgusApp;
beforeAll(() => {
  db = openDb(":memory:");
  db.setMeta("last_backup_at", "2026-06-11T00:00:00.000Z");
  db.setMeta("last_backup_ok", "1");
  app = buildApp(db, {
    adminToken: null, ingestToken: null, demo: false, countUnkeyed: false,
    redactContent: false, serverRunId: "t", now: () => 1_700_000_000_000,
    diskSoftLimitBytes: null, backupDir: "/tmp/argus-no-such-backup",
  });
});
afterAll(() => db.raw.close());

test("/api/status exposes disk{} and backup{} blocks (additive)", async () => {
  const res = await app.request("/api/status");
  expect(res.status).toBe(200);
  const j = await res.json() as any;
  expect(j.disk).toBeDefined();
  expect(typeof j.disk.db_bytes).toBe("number");
  expect(typeof j.disk.wal_bytes === "number" || j.disk.wal_bytes === null).toBe(true);
  expect(typeof j.disk.backup_bytes).toBe("number");
  expect("soft_limit_bytes" in j.disk).toBe(true);
  expect("projected_days" in j.disk).toBe(true);
  expect(j.backup).toBeDefined();
  expect(j.backup.last_backup_at).toBe("2026-06-11T00:00:00.000Z");
  expect(j.backup.last_backup_ok).toBe(true);
});

describe("projected_days derivation (§10.4 — pinned semantics)", () => {
  test("growth = dbBytes / DISTINCT event-days (NOT per-event), within the 7d window", async () => {
    const d = openDb(":memory:");
    // 3 events but only 2 DISTINCT days → denominator must be 2, not 3.
    seedEvent(d, "e1", INSIDE_DAY_A);
    seedEvent(d, "e2", INSIDE_DAY_A);
    seedEvent(d, "e3", INSIDE_DAY_B);
    const a = buildApp(d, {
      adminToken: null, ingestToken: null, demo: false, countUnkeyed: false,
      redactContent: false, serverRunId: "t", now: () => NOW_MS,
      diskSoftLimitBytes: 1_000_000_000, backupDir: "/tmp/argus-no-such-backup",
    });
    const j = await (await a.request("/api/status")).json() as any;
    const dbBytes = j.disk.db_bytes as number;
    const backupBytes = j.disk.backup_bytes as number; // 0 (no such dir)
    const expected = projectedDaysToLimit(dbBytes + backupBytes, 1_000_000_000, Math.floor(dbBytes / 2));
    expect(j.disk.projected_days).toBe(expected);
    // Sanity: with a 1GB limit on a tiny in-memory db this is a large positive number,
    // and it must NOT equal the /3 (per-event) derivation.
    expect(j.disk.projected_days).toBeGreaterThan(0);
    expect(j.disk.projected_days).not.toBe(
      projectedDaysToLimit(dbBytes + backupBytes, 1_000_000_000, Math.floor(dbBytes / 3))
    );
    d.raw.close();
  });

  test("idle DB (rows present, NO events in last 7d) + soft limit → projected_days null (no max-pessimism)", async () => {
    const d = openDb(":memory:");
    seedEvent(d, "old1", OLD_TS); // exists, but outside the 7d window
    seedEvent(d, "old2", OLD_TS);
    const a = buildApp(d, {
      adminToken: null, ingestToken: null, demo: false, countUnkeyed: false,
      redactContent: false, serverRunId: "t", now: () => NOW_MS,
      diskSoftLimitBytes: 1_000, backupDir: "/tmp/argus-no-such-backup",
    });
    const j = await (await a.request("/api/status")).json() as any;
    expect(j.disk.soft_limit_bytes).toBe(1_000);    // limit IS set
    expect(j.disk.db_bytes).toBeGreaterThan(0);       // db is non-empty
    expect(j.disk.projected_days).toBeNull();         // …yet no recent growth signal → unknown
    d.raw.close();
  });
});
