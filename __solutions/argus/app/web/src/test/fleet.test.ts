import { describe, test, expect } from "vitest";
import { groupSessions, countNeedsYou } from "../lib/fleet";
import type { SessionRow } from "../lib/types";

const mk = (id: string, status: SessionRow["status"], inferred = 0): SessionRow =>
  ({ session_id: id, source: "cc", source_app: "a", cwd: null, transcript_path: null, pid: null,
     started_at: null, last_event_at: "2026-06-11T00:00:00Z", ended_at: null, status,
     status_changed_at: null, attention_since: null, attention_inferred: inferred as 0 | 1,
     session_version: 1, model_last: null, context_used: null, context_window: null,
     context_pct: null, title: null, git_branch: null, tok_in: null, tok_out: null,
     tok_cache_r: null, tok_cache_w: null, cost_usd: null, tool_count: null, error_count: null,
     compaction_count: null });

describe("fleet grouping", () => {
  test("groups in order NEEDS YOU, WORKING, IDLE, DONE, STALE", () => {
    const g = groupSessions([
      mk("d", "done"), mk("w", "working"), mk("n", "needs_you"),
      mk("i", "idle"), mk("u", "unknown"),
    ]);
    expect(g.map((grp) => grp.key)).toEqual(["needs_you", "working", "idle", "done", "stale"]);
  });
  test("unknown/null land in stale, never in working/done", () => {
    const g = groupSessions([mk("u", "unknown"), mk("x", null)]);
    const stale = g.find((grp) => grp.key === "stale")!;
    expect(stale.sessions.map((s) => s.session_id).sort()).toEqual(["u", "x"]);
  });
  test("within needs_you, confirmed sorts above inferred", () => {
    const g = groupSessions([mk("inf", "needs_you", 1), mk("conf", "needs_you", 0)]);
    const ny = g.find((grp) => grp.key === "needs_you")!;
    expect(ny.sessions.map((s) => s.session_id)).toEqual(["conf", "inf"]);
  });
  test("null attention_inferred is confirmed — sorts above inferred (=== 1 is the only inferred)", () => {
    const g = groupSessions([
      mk("inf", "needs_you", 1),
      { ...mk("nul", "needs_you"), attention_inferred: null },
    ]);
    const ny = g.find((grp) => grp.key === "needs_you")!;
    expect(ny.sessions.map((s) => s.session_id)).toEqual(["nul", "inf"]);
  });
});

describe("needs_you counting (§9.2 / K2)", () => {
  test("confirmed and inferred counted separately", () => {
    const c = countNeedsYou([
      mk("a", "needs_you", 0), mk("b", "needs_you", 0), mk("c", "needs_you", 1),
      mk("d", "working"),
    ]);
    expect(c).toEqual({ confirmed: 2, inferred: 1 });
  });
  test("null attention_inferred counts as confirmed (only === 1 is inferred)", () => {
    const c = countNeedsYou([
      { ...mk("x", "needs_you"), attention_inferred: null },
      mk("y", "needs_you", 1),
    ]);
    expect(c).toEqual({ confirmed: 1, inferred: 1 });
  });
});
