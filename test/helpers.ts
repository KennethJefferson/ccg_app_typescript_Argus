import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { openDb, type ArgusDb } from "../src/db";

export function tmpDb(): ArgusDb {
  return openDb(join(mkdtempSync(join(tmpdir(), "argus-")), "t.db"));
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
