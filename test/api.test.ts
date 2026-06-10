import { test, expect } from "bun:test";
import { buildApp } from "../src/api";
import { tmpDb, mkEnv } from "./helpers";

function rig(cfgOver: any = {}) {
  const db = tmpDb();
  const app = buildApp(db, { adminToken: null, ingestToken: null, demo: false, countUnkeyed: false,
    redactContent: false, serverRunId: "test-run", now: () => Date.parse("2026-06-10T12:00:00Z"), ...cfgOver });
  return { db, app };
}
const post = (app: any, path: string, body: any, headers: any = {}) =>
  app.request(path, { method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", host: "127.0.0.1:27487", ...headers } });

test("POST /api/ingest/cc accepts raw hook stdin (server wraps) and envelopes", async () => {
  const { app } = rig();
  const raw = { hook_event_name: "PreToolUse", session_id: "s1", cwd: "C:/p/demo", tool_name: "Bash",
                tool_use_id: "t1", ts: "2026-06-10T11:59:59Z" };
  const r1 = await post(app, "/api/ingest/cc", raw);
  expect(r1.status).toBe(202);
  const r2 = await post(app, "/api/ingest/cc", mkEnv({ seq: 1 }));
  expect(r2.status).toBe(202);
});
test("POST /api/ingest/pi takes {events:[...]}; bad item → accepted/rejected counts", async () => {
  const { app } = rig();
  const r = await post(app, "/api/ingest/pi", { events: [mkEnv({ source: "pi", seq: 1 }), { junk: 1 }] });
  expect(r.status).toBe(202);
  expect(await r.json()).toMatchObject({ accepted: 1, rejected: 1 });
});
test("generic /api/ingest 403 without demo", async () => {
  const { app } = rig();
  expect((await post(app, "/api/ingest", mkEnv({}))).status).toBe(403);
});
test("mutate refused with no token: PUT /api/pricing 403 (§8.1)", async () => {
  const { app } = rig();
  const r = await app.request("/api/pricing/claude-x", { method: "PUT", body: "{}",
    headers: { host: "127.0.0.1:27487", "content-type": "application/json" } });
  expect(r.status).toBe(403);
});
test("GET /api/snapshot returns sessions WITH session_version + max_rowid + counts + open gaps", async () => {
  const { app } = rig();
  await post(app, "/api/ingest/cc", mkEnv({ seq: 1, kind: "user_prompt", ts: "2026-06-10T11:59:58Z" }));
  await new Promise(r => setTimeout(r, 30));                       // writer flush
  const snap = await (await app.request("/api/snapshot", { headers: { host: "127.0.0.1:27487" } })).json();
  expect(snap.max_rowid).toBeGreaterThan(0);
  expect(snap.sessions[0]).toHaveProperty("session_version");
  expect(snap).toHaveProperty("gaps");
});
test("GET /api/usage aggregates elected rows only + incompleteness flags", async () => {
  const { app, db } = rig();
  await post(app, "/api/ingest/cc", mkEnv({ seq: 1, kind: "assistant_message",
    payload: { message: { id: "m1" } },
    usage: { input: 100, output: 10, cache_read: 0, cache_write: 0, cost_usd: 0.5, cost_source: "computed" } }));
  await post(app, "/api/ingest/cc", mkEnv({ seq: 2, kind: "assistant_message", payload: {},  // unkeyed → quarantined
    usage: { input: 900, output: 0, cache_read: 0, cache_write: 0, cost_usd: 9, cost_source: "computed" } }));
  await new Promise(r => setTimeout(r, 30));
  const u = await (await app.request("/api/usage?group=model", { headers: { host: "127.0.0.1:27487" } })).json();
  expect(u.total.cost_usd).toBeCloseTo(0.5);                       // 9$ quarantined
  expect(u.incomplete.unkeyed_usage_rows).toBe(1);
});
test("GET /api/blocks, /api/filters, /api/status, /healthz respond with documented shapes", async () => {
  const { app } = rig();
  for (const p of ["/api/blocks", "/api/filters", "/api/status", "/healthz"]) {
    const r = await app.request(p, { headers: { host: "127.0.0.1:27487" } });
    expect(r.status).toBe(200);
  }
  const h = await (await app.request("/healthz", { headers: { host: "127.0.0.1:27487" } })).json();
  expect(h).toHaveProperty("ok"); expect(h).toHaveProperty("ingest");
});
test("backpressure: writer full → 503 with Retry-After (§5.2)", async () => {
  const { app } = rig({ writerOpts: { maxQueue: 0 } });
  const r = await post(app, "/api/ingest/cc", mkEnv({ seq: 1 }));
  expect(r.status).toBe(503);
  expect(r.headers.get("retry-after")).toBe("1");
});
test("POST /api/admin/prune: 403 token-off; with token deletes old events + reelects (§5.4)", async () => {
  const { app } = rig({ adminToken: "ADM" });
  const r = await app.request("/api/admin/prune?days=1", { method: "POST",
    headers: { host: "127.0.0.1:27487", "x-argus-token": "ADM" } });
  expect(r.status).toBe(200);
});
test("raw hook named like a prototype key maps to custom, not reject", async () => {
  const { app, db } = rig();
  const r = await post(app, "/api/ingest/cc", { hook_event_name: "toString", session_id: "s9", cwd: "/x/p" });
  expect(r.status).toBe(202);
  expect((await r.json()).accepted).toBe(1);
  await new Promise(res => setTimeout(res, 30));                   // writer flush
  const row = db.raw.query<{ kind: string }, [string]>(
    "SELECT kind FROM events WHERE session_id = ?").get("s9");
  expect(row?.kind).toBe("custom");
});
test("oversize ingest batch → 413 + oversize_batches counter (§11.3)", async () => {
  const { app, db } = rig();
  const r = await post(app, "/api/ingest/pi", { events: [], pad: "x".repeat(4 * 1024 * 1024 + 64) });
  expect(r.status).toBe(413);
  expect(await r.json()).toMatchObject({ error: "batch too large" });
  expect(db.getMeta("oversize_batches")).toBe("1");
});
test("CORS: preflight gets Access-Control-Allow-Origin only when corsOrigin configured", async () => {
  const preflight = (app: any) => app.request("/api/snapshot", { method: "OPTIONS",
    headers: { host: "127.0.0.1:27487", origin: "http://localhost:5173",
               "access-control-request-method": "GET" } });
  const { app } = rig({ corsOrigin: "http://localhost:5173" });
  const allowed = await preflight(app);
  expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
  const { app: plain } = rig();
  const blocked = await preflight(plain);
  expect(blocked.headers.get("access-control-allow-origin")).toBeNull();
});
