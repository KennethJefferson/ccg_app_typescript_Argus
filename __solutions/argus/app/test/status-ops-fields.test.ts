import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { openDb, type ArgusDb } from "../src/db";
import { buildApp, type ArgusApp } from "../src/api";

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
