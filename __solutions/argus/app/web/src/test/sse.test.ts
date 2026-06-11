import { describe, test, expect } from "vitest";
import { makeStore, applyFrame } from "../lib/sse";
import type { SessionRow, EventRow } from "../lib/types";

const sess = (id: string, ver: number, status: SessionRow["status"]): SessionRow =>
  ({ session_id: id, source: "cc", source_app: "x", cwd: null, transcript_path: null, pid: null,
     started_at: null, last_event_at: null, ended_at: null, status, status_changed_at: null,
     attention_since: null, attention_inferred: 0, session_version: ver, model_last: null,
     context_used: null, context_window: null, context_pct: null, title: null, git_branch: null,
     tok_in: null, tok_out: null, tok_cache_r: null, tok_cache_w: null, cost_usd: null,
     tool_count: null, error_count: null, compaction_count: null });

const ev = (id: number): EventRow =>
  ({ id, event_id: `e${id}`, source: "cc", source_app: "x", session_id: "s1", agent_id: null,
     seq: null, ts: "2026-06-11T00:00:00Z", kind: "tool_start", name: "Bash", model: null,
     tok_in: null, tok_out: null, tok_cache_r: null, tok_cache_w: null, cost_usd: null,
     cost_source: null, ingest_path: "hook", payload: {} });

describe("sse store reducer", () => {
  test("hydrate seeds sessions, counts, today, gaps, and the cursor", () => {
    const s = makeStore();
    s.hydrate({ sessions: [sess("s1", 1, "working")], counts: { working: 1 },
      today: { cost_usd: 1.5, tok_total: 100, events: 3 }, max_rowid: 42, gaps: [] });
    expect(s.state.sessions.get("s1")!.status).toBe("working");
    expect(s.state.cursor).toBe(42);
    expect(s.state.today.cost_usd).toBe(1.5);
  });

  test("argus.session upserts by id, keeping the higher session_version", () => {
    const s = makeStore();
    s.hydrate({ sessions: [sess("s1", 5, "working")], counts: {}, today: { cost_usd: 0, tok_total: 0, events: 0 }, max_rowid: 0, gaps: [] });
    applyFrame(s, "argus.session", sess("s1", 4, "idle"));   // stale — ignored
    expect(s.state.sessions.get("s1")!.status).toBe("working");
    applyFrame(s, "argus.session", sess("s1", 6, "needs_you")); // newer — applied
    expect(s.state.sessions.get("s1")!.status).toBe("needs_you");
  });

  test("argus.event appends and caps the buffer at 1000 (oldest dropped)", () => {
    const s = makeStore();
    for (let i = 1; i <= 1005; i++) applyFrame(s, "argus.event", ev(i));
    expect(s.state.events.length).toBe(1000);
    expect(s.state.events[0]!.id).toBe(6);          // 1..5 dropped
    expect(s.state.events.at(-1)!.id).toBe(1005);
    expect(s.state.cursor).toBe(1005);              // cursor advances to newest event id
  });

  test("a duplicate event id is not appended twice", () => {
    const s = makeStore();
    applyFrame(s, "argus.event", ev(10));
    applyFrame(s, "argus.event", ev(10));
    expect(s.state.events.length).toBe(1);
  });

  test("hello reset:true clears live buffer and signals 'reset'", () => {
    const s = makeStore();
    applyFrame(s, "argus.event", ev(1));
    // wire shape is snake_case { max_rowid, server_run_id, reset }
    const sig = applyFrame(s, "argus.hello", { max_rowid: 0, server_run_id: "r2", reset: true });
    expect(sig).toBe("reset");
    expect(s.state.events.length).toBe(0);
    expect(s.state.serverRunId).toBe("r2"); // read from server_run_id, not serverRunId
  });

  test("non-reset hello signals 'rehydrate', sets run id, keeps the event buffer", () => {
    const s = makeStore();
    applyFrame(s, "argus.event", ev(1));
    const sig = applyFrame(s, "argus.hello", { max_rowid: 0, server_run_id: "abc", reset: false });
    expect(sig).toBe("rehydrate");
    expect(s.state.serverRunId).toBe("abc"); // §8.2: rebase session state, run id from wire
    expect(s.state.events.length).toBe(1);   // events NOT cleared on a healthy reconnect
  });

  test("subscribers are notified on change", () => {
    const s = makeStore();
    let n = 0;
    s.subscribe(() => { n++; });
    applyFrame(s, "argus.event", ev(1));
    expect(n).toBe(1);
  });
});
