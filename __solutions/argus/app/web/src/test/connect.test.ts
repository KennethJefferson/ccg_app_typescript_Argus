import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import type { Snapshot, EventRow } from "../lib/types";

// Controllable api mock. vi.hoisted runs before the vi.mock factory (which is
// itself hoisted above imports), so the factory can close over `h`.
const h = vi.hoisted(() => {
  return {
    queue: [] as Array<{ ok: true; snap: Snapshot } | { ok: false }>,
    calls: 0,
  };
});

vi.mock("../lib/api", () => ({
  apiBase: "",
  getSnapshot: vi.fn(async () => {
    h.calls++;
    const next = h.queue.shift();
    if (!next || next.ok === false) throw new Error("snapshot unavailable");
    return next.snap;
  }),
}));

// Imported AFTER the mock is registered.
import { makeStore, connect } from "../lib/sse";

const snap = (max_rowid: number): Snapshot =>
  ({ sessions: [], counts: {}, today: { cost_usd: 0, tok_total: 0, events: 0 }, max_rowid, gaps: [] });

const ev = (id: number): EventRow =>
  ({ id, event_id: `e${id}`, source: "cc", source_app: "x", session_id: "s1", agent_id: null,
     seq: null, ts: "2026-06-11T00:00:00Z", kind: "tool_start", name: "Bash", model: null,
     tok_in: null, tok_out: null, tok_cache_r: null, tok_cache_w: null, cost_usd: null,
     cost_source: null, ingest_path: "hook", payload: {} });

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

class FakeES {
  static instances: FakeES[] = [];
  static get last() { return FakeES.instances.at(-1) ?? null; }
  url: string;
  listeners = new Map<string, (e: any) => void>();
  closed = false;
  closeCalls = 0;
  constructor(url: string) { this.url = url; FakeES.instances.push(this); }
  addEventListener(name: string, fn: (e: any) => void) { this.listeners.set(name, fn); }
  close() { this.closed = true; this.closeCalls++; }
  emit(name: string, dataObj: unknown) { this.listeners.get(name)?.({ data: JSON.stringify(dataObj) }); }
}

describe("connect(): reset vs rehydrate + rejection paths", () => {
  const realES = (globalThis as any).EventSource;

  beforeEach(() => {
    (globalThis as any).EventSource = FakeES as unknown as typeof EventSource;
    FakeES.instances = [];
    h.queue = [];
    h.calls = 0;
  });
  afterEach(() => {
    vi.clearAllMocks();
    (globalThis as any).EventSource = realES;
  });

  test("reset hello → old stream close()d AND a new EventSource opens at the rehydrated ?since", async () => {
    h.queue = [{ ok: true, snap: snap(10) }, { ok: true, snap: snap(77) }];
    const store = makeStore();
    const disconnect = await connect(store);

    const first = FakeES.last!;
    expect(first.url).toContain("since=10");          // opened at mount cursor
    expect(FakeES.instances.length).toBe(1);

    first.emit("argus.hello", { reset: true, server_run_id: "r2" });
    await flush();                                    // settle getSnapshot().finally(open)

    expect(first.closeCalls).toBe(1);                 // old stream closed
    expect(FakeES.instances.length).toBe(2);          // a NEW stream constructed
    const second = FakeES.last!;
    expect(second).not.toBe(first);
    expect(second.url).toContain("since=77");         // reopened at rehydrated cursor
    expect(h.calls).toBe(2);                          // mount + reset snapshot

    disconnect();
    expect(second.closed).toBe(true);
  });

  test("non-reset hello → NO close, NO new EventSource, but getSnapshot re-called and events preserved", async () => {
    h.queue = [{ ok: true, snap: snap(10) }, { ok: true, snap: snap(50) }];
    const store = makeStore();
    const disconnect = await connect(store);

    const first = FakeES.last!;
    expect(first.url).toContain("since=10");
    first.emit("argus.event", ev(101));
    first.emit("argus.event", ev(102));
    expect(store.state.events.length).toBe(2);

    first.emit("argus.hello", { reset: false, server_run_id: "same" });
    await flush();

    expect(first.closeCalls).toBe(0);                 // stream NOT closed
    expect(FakeES.instances.length).toBe(1);          // NO new EventSource
    expect(h.calls).toBe(2);                          // rehydrate snapshot pulled
    expect(store.state.cursor).toBe(50);              // session state rebased
    expect(store.state.events.length).toBe(2);        // live buffer preserved (keepEvents)

    disconnect();
  });

  test("rejecting getSnapshot at mount → connect() still resolves a disconnect fn, no unhandled rejection, stream still opens", async () => {
    h.queue = [{ ok: false }];                        // mount snapshot fails
    const store = makeStore();
    const disconnect = await connect(store);          // must NOT throw

    expect(typeof disconnect).toBe("function");
    expect(FakeES.instances.length).toBe(1);          // stream opened despite failed hydrate
    const first = FakeES.last!;
    expect(first.url).toContain("since=0");           // cursor still default 0

    // store recovers when the stream later emits a hello (rehydrate succeeds)
    h.queue = [{ ok: true, snap: snap(33) }];
    first.emit("argus.hello", { reset: false, server_run_id: "r1" });
    await flush();
    expect(store.state.cursor).toBe(33);
    expect(store.state.serverRunId).toBe("r1");

    disconnect();
  });

  test("reset path still reopens even if the rehydrate snapshot REJECTS (.finally(open))", async () => {
    h.queue = [{ ok: true, snap: snap(10) }, { ok: false }]; // mount ok, reset snapshot fails
    const store = makeStore();
    const disconnect = await connect(store);
    const first = FakeES.last!;

    first.emit("argus.hello", { reset: true, server_run_id: "r2" });
    await flush();

    expect(first.closeCalls).toBe(1);                 // old stream closed
    expect(FakeES.instances.length).toBe(2);          // reopened anyway (no wedge)
    const second = FakeES.last!;
    // hydrate never ran (snapshot rejected) so cursor stayed at the mount value 10
    expect(second.url).toContain("since=10");

    disconnect();
  });

  test("disconnect() gates reopen: a reset hello after disconnect does not spawn a new stream", async () => {
    h.queue = [{ ok: true, snap: snap(10) }, { ok: true, snap: snap(77) }];
    const store = makeStore();
    const disconnect = await connect(store);
    const first = FakeES.last!;
    disconnect();
    expect(first.closed).toBe(true);

    first.emit("argus.hello", { reset: true, server_run_id: "r2" });
    await flush();
    expect(FakeES.instances.length).toBe(1);          // closed flag prevents open()
  });
});
