import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";
import { maintainFromRows } from "../src/maintain";

const env = (over: Record<string, unknown>) => EnvelopeSchema.parse({
  source: "cc", session_id: "s1", ts: "2026-06-10T01:00:00.000Z", kind: "custom", ...over,
});

function insert(db: any, e: any): number {
  let rowid: number | null = null;
  db.raw.transaction(() => { rowid = ingestWithElection(db, e); })();
  return rowid!;
}

test("agent lifecycle: start → running, stop → done; current_tool tracks tool_start/end", () => {
  const db = tmpDb();
  const ids = [
    insert(db, env({ kind: "agent_start", agent_id: "a1", name: "review Task 5", payload: { agent_type: "general-purpose", call_id: "toolu_1" } })),
    insert(db, env({ kind: "tool_start", agent_id: "a1", name: "Read", payload: { call_id: "t1" } })),
  ];
  maintainFromRows(db, ids);
  let row = db.raw.query("SELECT * FROM agents WHERE agent_id='a1' AND session_id='s1'").get() as any;
  expect(row.status).toBe("running");
  expect(row.type).toBe("general-purpose");
  expect(row.current_tool).toBe("Read");
  const more = [
    insert(db, env({ kind: "tool_end", agent_id: "a1", payload: { call_id: "t1", status: "ok" } })),
    insert(db, env({ kind: "subagent_stop", agent_id: "a1", ts: "2026-06-10T01:05:00.000Z" })),
  ];
  maintainFromRows(db, more);
  row = db.raw.query("SELECT * FROM agents WHERE agent_id='a1'").get() as any;
  expect(row.status).toBe("done");
  expect(row.current_tool).toBeNull();
  expect(row.ended_at).toBe("2026-06-10T01:05:00.000Z");
});

test("task_update upserts tasks; later status wins", () => {
  const db = tmpDb();
  maintainFromRows(db, [insert(db, env({ kind: "task_update", name: "Write Plan 2", payload: { task_id: "1", subject: "Write Plan 2", status: "in_progress" } }))]);
  maintainFromRows(db, [insert(db, env({ kind: "task_update", name: "Write Plan 2", payload: { task_id: "1", subject: "Write Plan 2", status: "completed" } }))]);
  const rows = db.raw.query("SELECT * FROM tasks WHERE session_id='s1'").all() as any[];
  expect(rows.length).toBe(1);
  expect(rows[0].status).toBe("completed");
});

test("ai-title custom → sessions.title; gitBranch payload → sessions.git_branch", () => {
  const db = tmpDb();
  db.raw.run("INSERT INTO sessions (session_id, session_version) VALUES ('s1', 0)");
  maintainFromRows(db, [
    insert(db, env({ kind: "custom", name: "ai-title", payload: { aiTitle: "ARGUS capture build" } })),
    insert(db, env({ kind: "assistant_message", payload: { gitBranch: "main", message: { id: "msg_x" } } })),
  ]);
  const s = db.raw.query("SELECT title, git_branch FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.title).toBe("ARGUS capture build");
  expect(s.git_branch).toBe("main");
});

test("agent totals recompute from elected rows only", () => {
  const db = tmpDb();
  const ids = [
    insert(db, env({ kind: "agent_start", agent_id: "a1" })),
    insert(db, env({ kind: "assistant_message", agent_id: "a1", payload: { message: { id: "m1" } }, usage: { input: 100, output: 50, cache_read: 0, cache_write: 0, cost_usd: 0.01, cost_source: "computed" } })),
  ];
  maintainFromRows(db, ids);
  const row = db.raw.query("SELECT tok_total, cost_usd FROM agents WHERE agent_id='a1'").get() as any;
  expect(row.tok_total).toBe(150);
  expect(row.cost_usd).toBeCloseTo(0.01, 6);
});
