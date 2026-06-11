import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll } from "bun:test";
import { openDb, type ArgusDb } from "../src/db";

const opened: ArgusDb[] = [];
afterAll(() => { for (const d of opened.splice(0)) { try { d.raw.close(); } catch {} } });

export function tmpDb(): ArgusDb {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "argus-")), "t.db"));
  opened.push(db);
  return db;
}

/** Fresh scratch dir; caller cleans via the returned dispose. */
export function tmpDir(prefix = "argus-test-"): { path: string; dispose(): void } {
  const path = mkdtempSync(join(tmpdir(), prefix));
  return { path, dispose: () => rmSync(path, { recursive: true, force: true }) };
}

export function mkEnv(over: Partial<Record<string, unknown>> = {}) {
  return {
    source: "cc",
    session_id: "s1",
    ts: "2026-06-10T12:00:00.000Z",
    kind: "user_prompt",
    payload: {},
    ...over,
  };
}
