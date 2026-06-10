/**
 * §16 End-to-end smoke test: boots a real stack in-process on an ephemeral
 * port, seeds the demo fleet via seedDemo(), and validates status derivation,
 * money election, SSE streaming, and timeline/detail endpoint shapes.
 *
 * Step order: test written first (TDD), seeder written second.
 */
import { test, expect, afterAll, beforeAll } from "bun:test";
import { tmpDb } from "./helpers";
import { buildApp, type ArgusApp } from "../src/api";
import { Derive } from "../src/derive";
import { seedPricing } from "../src/cost";
import { seedDemo } from "../scripts/seed-demo";
import type { PricingRow } from "../src/cost";
import pricingFixture from "../fixtures/pricing-seed.json" assert { type: "json" };

// ─────────────────────────────── boot ────────────────────────────────

let server: ReturnType<typeof Bun.serve>;
let app: ArgusApp;
let baseUrl: string;

beforeAll(() => {
  const db = tmpDb();
  // Seed pricing so CC model costs are computable (server.ts does this; test must be explicit)
  seedPricing(db, pricingFixture as PricingRow[]);

  app = buildApp(db, {
    adminToken: null,
    ingestToken: null,
    demo: false,
    countUnkeyed: false,
    redactContent: false,
    serverRunId: "e2e",
    now: () => Date.now(),
  });

  server = Bun.serve({ port: 0, fetch: app.fetch, idleTimeout: 0 });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

// ─────────────────── helpers ───────────────────────────────────────────

/** Poll /api/snapshot until predicate returns truthy or deadline passes. */
async function pollSnapshot(
  pred: (snap: any) => boolean,
  deadlineMs = 2000,
  intervalMs = 50
): Promise<any> {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    const snap = await fetch(`${baseUrl}/api/snapshot`).then((r) => r.json());
    if (pred(snap)) return snap;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return fetch(`${baseUrl}/api/snapshot`).then((r) => r.json());
}

/** Find a session in snapshot by session_id. */
function findSession(snap: any, id: string): any {
  return (snap.sessions as any[]).find((s: any) => s.session_id === id);
}

// Tests 2-4 depend on Test 1's seeded data (shared server/db across the file).
let seeded = false;

// ─────────────────────────── Test 1 ──────────────────────────────────

test("seed posts and statuses derive", async () => {
  const result = await seedDemo(baseUrl);
  expect(result.posted).toBeGreaterThan(40);
  expect(result.sessions).toContain("demo-cc-1");
  expect(result.sessions).toContain("demo-cc-2");
  expect(result.sessions).toContain("demo-pi-1");

  // Poll until all three sessions appear with expected statuses (2s deadline)
  const snap = await pollSnapshot(
    (s) => {
      const cc1 = findSession(s, "demo-cc-1");
      const cc2 = findSession(s, "demo-cc-2");
      const pi1 = findSession(s, "demo-pi-1");
      return (
        cc1?.status === "needs_you" &&
        cc2?.status === "working" &&
        (pi1?.status === "idle" || pi1?.status === "working")
      );
    },
    2000
  );

  const cc1 = findSession(snap, "demo-cc-1");
  const cc2 = findSession(snap, "demo-cc-2");
  const pi1 = findSession(snap, "demo-pi-1");

  // demo-cc-1: needs_you CONFIRMED (permission_request unresolved), NOT inferred
  expect(cc1).toBeDefined();
  expect(cc1.status).toBe("needs_you");
  expect(cc1.attention_inferred).toBeFalsy();

  // demo-cc-2: working (recent activity)
  expect(cc2).toBeDefined();
  expect(cc2.status).toBe("working");

  // demo-pi-1: idle (heartbeat fresh + >60s silence) OR working
  // Note: heartbeat 10s ago + last real activity 3min ago → idle.
  // If event timestamps slip relative to real-now, it may transiently show working.
  expect(pi1).toBeDefined();
  expect(["idle", "working"]).toContain(pi1.status);

  // counts object present
  expect(snap.counts).toBeDefined();

  // max_rowid > 40 (we posted ~47 events across the 3 sessions)
  expect(snap.max_rowid).toBeGreaterThan(40);

  seeded = true;
});

// ─────────────────────────── Test 2 ──────────────────────────────────

test("money is elected-only and provenance-labeled", async () => {
  expect(seeded).toBe(true); // requires Test 1's data — fail fast with a real cause

  // /api/usage: total cost > 0 (CC events have pricing seeded, PI reports cost_usd)
  const usage = await fetch(`${baseUrl}/api/usage`).then((r) => r.json());
  expect(usage.total.cost_usd).toBeGreaterThan(0);

  // PI session detail: cost_usd > 0 (envelope reported cost_usd)
  const piDetail = await fetch(`${baseUrl}/api/sessions/demo-pi-1`).then((r) => r.json());
  expect(piDetail.session).toBeDefined();
  expect(piDetail.session.cost_usd).toBeGreaterThan(0);

  // CC sessions must also show computed cost (pricing seeded in beforeAll)
  const cc2Detail = await fetch(`${baseUrl}/api/sessions/demo-cc-2`).then((r) => r.json());
  expect(cc2Detail.session).toBeDefined();
  // cost_usd may be null if no elected usage rows, but it should have token counts
  // The CC session posts assistant_messages with usage — cost should be > 0
  expect(cc2Detail.session.cost_usd).toBeGreaterThan(0);
});

// ─────────────────────────── Test 3 ──────────────────────────────────

test("SSE end-to-end: hello → replay → live", async () => {
  expect(seeded).toBe(true); // requires Test 1's data — fail fast with a real cause

  // SSE frame type
  type SseFrame = { event: string; id: string | null; data: unknown };

  /** Parse raw text into SSE frames. Returns [frames[], remainder]. */
  const parseFrames = (text: string): [SseFrame[], string] => {
    const parts = text.split("\n\n");
    const remainder = parts.pop() ?? "";
    const out: SseFrame[] = [];
    for (const part of parts) {
      if (part.trim() === "") continue;
      let event = "message";
      let id: string | null = null;
      let dataStr: string | null = null;
      for (const line of part.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7).trim();
        else if (line.startsWith("id: ")) id = line.slice(4).trim();
        // SSE spec: multiple data lines concatenate with "\n"
        else if (line.startsWith("data: "))
          dataStr = dataStr === null ? line.slice(6) : dataStr + "\n" + line.slice(6);
      }
      const joined = dataStr ?? "";
      let data: unknown = joined;
      try { data = JSON.parse(joined); } catch {}
      out.push({ event, id, data });
    }
    return [out, remainder];
  };

  // Open SSE stream at since=0 (replay all events seeded by Test 1)
  const ac = new AbortController();
  const res = await fetch(`${baseUrl}/api/stream?since=0`, {
    signal: ac.signal,
    headers: { accept: "text/event-stream" },
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);

  // Background reader: continuously drains the stream into a shared queue.
  // A single reader.read() Promise is kept in-flight at a time; no concurrent reads.
  const frameQueue: SseFrame[] = [];
  let rawBuf = "";
  let streamDone = false;
  const dec = new TextDecoder();
  const reader = res.body!.getReader();

  const drainLoop = async () => {
    try {
      while (!ac.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) { streamDone = true; break; }
        rawBuf += dec.decode(value, { stream: true });
        const [frames, rem] = parseFrames(rawBuf);
        rawBuf = rem;
        frameQueue.push(...frames);
      }
    } catch { streamDone = true; }
  };
  // Start the background drain (no await — it runs concurrently)
  const drainPromise = drainLoop();

  /** Wait until a frame is available in the queue or timeout (ms) elapses. */
  const nextFrame = async (timeoutMs: number): Promise<SseFrame | null> => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (frameQueue.length > 0) return frameQueue.shift()!;
      if (streamDone) return null;
      await new Promise((r) => setTimeout(r, 10));
    }
    return null;
  };

  // First frame: argus.hello
  // Since=0 on a fresh DB with events starting at rowid=1: oldest=1, n=0 → 0 < 0 = false → reset=false.
  const hello = await nextFrame(2000);
  expect(hello).not.toBeNull();
  expect(hello!.event).toBe("argus.hello");
  const helloData = hello!.data as any;
  expect(helloData).toHaveProperty("server_run_id", "e2e");
  expect(helloData).toHaveProperty("max_rowid");
  expect(helloData.reset).toBe(false);

  // Collect replay frames (seeded by Test 1)
  let replayMax = 0;
  let replayCount = 0;
  let sessionFrameAfterEvents = 0;
  for (let i = 0; i < 500; i++) {
    const f = await nextFrame(500);
    if (f === null) break;
    if (f.event === "argus.event" && f.id !== null) {
      const rowid = Number(f.id);
      if (rowid > replayMax) replayMax = rowid;
      replayCount++;
    }
    if (f.event === "argus.session" && replayCount > 5) {
      sessionFrameAfterEvents++;
      if (sessionFrameAfterEvents >= 2) break; // replay winding down
    }
  }
  expect(replayCount).toBeGreaterThan(0);

  // Post a NEW live event — writer flush fires ~20ms later, broadcasting to the open stream
  const postRes = await fetch(`${baseUrl}/api/ingest/cc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      hook_event_name: "SessionStart",
      session_id: "demo-live-probe",
      cwd: "C:/p/live-test",
      ts: new Date().toISOString(),
    }),
  });
  expect(postRes.status).toBe(202);

  // Read until a live argus.event with id > replayMax arrives
  let liveFrame: SseFrame | null = null;
  const liveDeadline = Date.now() + 2000; // generous: flush ~20ms + network
  while (Date.now() < liveDeadline) {
    const f = await nextFrame(300);
    if (f === null) break;
    if (f.event === "argus.event" && f.id !== null && Number(f.id) > replayMax) {
      liveFrame = f;
      break;
    }
  }
  expect(liveFrame).not.toBeNull();
  expect(Number(liveFrame!.id)).toBeGreaterThan(replayMax);

  // Abort the stream — the request signal listener + ReadableStream cancel path
  // must reap the client from the hub (hub reachable via app.ctx).
  ac.abort();
  reader.cancel().catch(() => {});
  await drainPromise.catch(() => {});

  // Poll until the hub reports zero clients (2s deadline; cleanup is near-immediate)
  const reapDeadline = Date.now() + 2000;
  while (app.ctx.hub.clients() > 0 && Date.now() < reapDeadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  expect(app.ctx.hub.clients()).toBe(0);
});

// ─────────────────────────── Test 4 ──────────────────────────────────

test("timeline + detail shapes", async () => {
  expect(seeded).toBe(true); // requires Test 1's data — fail fast with a real cause

  // GET /api/sessions/demo-cc-2/events?kinds=tool_start,tool_end
  const eventsRes = await fetch(
    `${baseUrl}/api/sessions/demo-cc-2/events?kinds=tool_start,tool_end`
  ).then((r) => r.json());
  expect(eventsRes.events).toBeDefined();
  expect(eventsRes.events.length).toBeGreaterThan(0);
  for (const ev of eventsRes.events as any[]) {
    expect(["tool_start", "tool_end"]).toContain(ev.kind);
    expect(ev.payload).toBeDefined();
    // payload should be an object (parsed), not a string
    expect(typeof ev.payload).toBe("object");
  }

  // GET /api/sessions/demo-cc-1 → session + agents + tasks + gaps keys
  const detailRes = await fetch(`${baseUrl}/api/sessions/demo-cc-1`).then((r) => r.json());
  expect(detailRes.session).toBeDefined();
  expect(Array.isArray(detailRes.agents)).toBe(true);
  expect(Array.isArray(detailRes.tasks)).toBe(true);
  expect(Array.isArray(detailRes.gaps)).toBe(true);
});
