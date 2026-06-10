import { test, expect } from "bun:test";
import { loadConfig } from "../src/config";
test("defaults per §10.3", () => {
  const c = loadConfig({});
  expect(c.port).toBe(27487);
  expect(c.adminToken).toBeNull(); expect(c.ingestToken).toBeNull();
  expect(c.tailWindowDays).toBe(30); expect(c.maxWatched).toBe(2000);
  expect(c.maxLineBytes).toBe(8 * 1024 * 1024);
  expect(c.retentionDays).toBeNull(); expect(c.redactContent).toBe(false);
  expect(c.countUnkeyed).toBe(false); expect(c.demo).toBe(false);
  expect(c.dbPath).toBe("argus.db");
});
test("env overrides parse", () => {
  const c = loadConfig({ ARGUS_PORT:"1234", ARGUS_TOKEN:"t", ARGUS_INGEST_TOKEN:"i",
    ARGUS_RETENTION_DAYS:"7", ARGUS_REDACT_CONTENT:"1", ARGUS_COUNT_UNKEYED:"1", ARGUS_DEMO:"1", ARGUS_DB:"x.db" });
  expect(c.port).toBe(1234); expect(c.adminToken).toBe("t"); expect(c.ingestToken).toBe("i");
  expect(c.retentionDays).toBe(7); expect(c.redactContent).toBe(true);
  expect(c.countUnkeyed).toBe(true); expect(c.demo).toBe(true); expect(c.dbPath).toBe("x.db");
});
