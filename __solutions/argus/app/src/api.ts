/**
 * §8 HTTP surface: buildApp() assembles writer → pipeline → derive → SSE hub
 * behind a Hono app, gated by the §8.1 authority matrix (auth.ts).
 *
 * buildApp returns the Hono app itself (tests drive it via app.request()),
 * augmented with `app.ctx = { writer, derive, hub, pipeline }` so server.ts
 * can reach the internals for timers and graceful shutdown. server.ts owns
 * ALL timers (15s alive+heartbeat, 5s sweep) and the stop sequence
 * (`await writer.flushNow()` BEFORE `writer.close()` — writer.ts contract).
 *
 * Writer default flushMs here is 20ms, NOT the writer's own 50ms default:
 * the API layer promises read-after-write to snapshot/usage consumers within
 * ~30ms (mandated tests await 30ms), and 20ms is still a comfortable
 * production batch window. An explicit opts.writerOpts.flushMs always wins.
 *
 * §11.5: no per-request logging in this module — query strings (which may
 * carry the SSE token) must never reach a log line.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { statSync } from "node:fs";
import type { ArgusDb } from "./db";
import { authorize, type AuthClass } from "./auth";
import { resolveStatic } from "./static";
import { Writer, type WriterOpts } from "./writer";
import { makePipeline, type IngestResult } from "./pipeline";
import { Derive, type SessionDelta } from "./derive";
import { SseHub, type ClientSink, type SseClient, type EventRow } from "./sse";
import { openGaps } from "./gaps";
import { computeCost, seedPricing, unpricedModels, type PricingRow } from "./cost";
import { computeBlocks, currentBlock, type UsageEvent } from "./blocks";
import { pruneOldEvents } from "./prune";
import { dirSize, projectedDaysToLimit } from "./disk";
import { maintainFromRows } from "./maintain";
import { SeqTracker } from "./seq-gaps";
import { CAPS } from "./caps";

// ─────────────────────────────── types ───────────────────────────────

export interface BuildOpts {
  adminToken: string | null;
  ingestToken: string | null;
  demo: boolean;
  /** Reserved (§7): aggregates in this build are unconditionally elected=1-only. */
  countUnkeyed: boolean;
  redactContent: boolean;
  /** ARGUS_CORS_ORIGIN: unset → no CORS middleware (same-origin default). */
  corsOrigin?: string | null;
  serverRunId: string;
  now: () => number;
  writerOpts?: WriterOpts;
  /** Plan 2: registry-fed liveness for derive (B9). Null-safe: absent → core behavior. */
  pidFresh?: (sessionId: string) => number | null;
  /** Plan 2: tailer stats for /api/status + /healthz; absent → zeros (core-only mode). */
  tailerStats?: () => { watched: number; lagMs: number | null; paused: boolean; overflow: number };
  /** Plan 3: absolute path to the built SPA (web/dist). Absent → no static
   *  serving (API-only mode; GET / → 404 JSON). server.ts passes it. */
  staticDir?: string | null;
  /** §10.4 disk surfacing: soft limit (bytes) for projected-days; null = off. */
  diskSoftLimitBytes?: number | null;
  /** §10.4/§12.7: backup dir for backup-dir size in /api/status. */
  backupDir?: string | null;
}

export interface AppCtx {
  writer: Writer;
  derive: Derive;
  hub: SseHub;
  pipeline: ReturnType<typeof makePipeline>;
}

export type ArgusApp = Hono & { ctx: AppCtx };

export type BroadcastableDelta = SessionDelta & Record<string, unknown>;

/** §8.2: argus.session frames are DERIVED SNAPSHOTS — they must carry the full
 *  sessions row (cost_usd, context_pct, attention_since, ...), not the 3-field
 *  SessionDelta the derive engine returns. One IN-list SELECT per batch; the
 *  delta's own fields are spread LAST so status/session_version always reflect
 *  the recompute that triggered the frame. A row missing (pruned between
 *  recompute and select) degrades to the bare delta — still version-correct.
 *  Shared by the onFlush wiring here and server.ts's 5s sweep broadcast. */
export function enrichDeltas(db: ArgusDb, deltas: SessionDelta[]): BroadcastableDelta[] {
  if (deltas.length === 0) return [];
  const qs = deltas.map(() => "?").join(",");
  const rows = db.raw
    .query<Record<string, unknown>, string[]>(`SELECT * FROM sessions WHERE session_id IN (${qs})`)
    .all(...deltas.map((d) => d.session_id));
  const byId = new Map(rows.map((r) => [r.session_id as string, r]));
  return deltas.map((d) => ({ ...byId.get(d.session_id), ...d }));
}

// ─────────────────────── raw CC hook wrap (§4.3) ───────────────────────

export const HOOK_KIND_MAP: Record<string, string> = {
  PreToolUse: "tool_start",
  PostToolUse: "tool_end",
  PostToolUseFailure: "tool_end",
  PermissionRequest: "permission_request",
  // §4.4: UserPromptSubmit MUST map to user_prompt — it is in the status
  // machine's resolver set, so hooks-only capture clears needs_you when the
  // user types. PermissionDenied → permission_decision resolves a pending
  // permission_request via call_id pairing. "custom" satisfies neither.
  UserPromptSubmit: "user_prompt",
  PermissionDenied: "permission_decision",
  Notification: "notification",
  Stop: "stop",
  SessionStart: "session_start",
  SessionEnd: "session_end",
  SubagentStart: "subagent_start",
  SubagentStop: "subagent_stop",
  PreCompact: "compaction",
  TaskCompleted: "task_update",
  TeammateIdle: "notification",
};

/** Leaf directory of a cwd, tolerant of both separators and trailing slashes. */
function leafDir(cwd: string): string {
  const parts = cwd.split(/[/\\]+/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

/**
 * §4.3: a body without a `kind` property is raw CC hook stdin — wrap it into
 * an Envelope-shaped object (the pipeline's EnvelopeSchema does the actual
 * validation/gating). Hoists are string-guarded so a malformed field degrades
 * to a default instead of rejecting the whole event downstream.
 */
export function wrapRawCcHook(body: Record<string, unknown>, nowIso?: string): Record<string, unknown> {
  const b = body as Record<string, any>;
  const hookName = typeof b.hook_event_name === "string" ? b.hook_event_name : "";
  // Object.hasOwn guard: a hook named like a prototype key ("toString",
  // "constructor") must map to custom — a bare index lookup would return the
  // inherited function and the schema would reject the whole event.
  const kind = Object.hasOwn(HOOK_KIND_MAP, hookName) ? HOOK_KIND_MAP[hookName]! : "custom";

  // Full original body survives as payload, merged with the call_id hoist.
  const payload: Record<string, unknown> = { ...body };
  if (b.tool_use_id != null) payload.call_id = b.tool_use_id;
  if (hookName === "PostToolUse") payload.status = "ok";
  else if (hookName === "PostToolUseFailure") payload.status = "error";

  let name = "";
  if (kind === "tool_start" || kind === "tool_end") {
    name = typeof b.tool_name === "string" ? b.tool_name : "";
  } else if (hookName === "Notification") {
    name = typeof b.notification_type === "string" && b.notification_type !== ""
      ? b.notification_type : "notification";
  } else if (hookName === "TeammateIdle") {
    name = "teammate_idle";
  } else if (kind === "custom") {
    name = hookName;
  }

  const cwd = typeof b.cwd === "string" ? b.cwd : "";
  return {
    source: "cc",
    session_id: b.session_id,
    ts: typeof b.ts === "string" && b.ts !== "" ? b.ts : nowIso ?? new Date().toISOString(),
    kind,
    name,
    cwd,
    source_app: leafDir(cwd),
    payload,
    ingest_path: "hook",
  };
}

// ─────────────────────── CC cost stamping (§7) ───────────────────────

/**
 * CC envelopes carry no cost; stamp it before the pipeline parses. Fires only
 * when tokens > 0 AND cost_usd is null AND a model is present — a non-null
 * cost (PI "reported", pre-computed) is NEVER overwritten. Unpriced models
 * stamp { cost_usd: null, cost_source: "unpriced" } so /api/status can list them.
 */
export function stampCcCost(db: ArgusDb, env: unknown): void {
  if (env === null || typeof env !== "object") return;
  const e = env as Record<string, any>;
  const u = e.usage;
  if (u === null || typeof u !== "object") return;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const tok = n(u.input) + n(u.output) + n(u.cache_read) + n(u.cache_write);
  if (tok <= 0) return;
  if (u.cost_usd != null) return;
  if (typeof e.model !== "string" || e.model === "") return;
  const provider = typeof e.provider === "string" && e.provider !== "" ? e.provider : "anthropic";
  const r = computeCost(db, provider, e.model, {
    input: n(u.input), output: n(u.output), cache_read: n(u.cache_read), cache_write: n(u.cache_write),
  });
  u.cost_usd = r.cost_usd;
  u.cost_source = r.cost_source;
}

// ───────────────────────── auth middleware (§8.1) ─────────────────────────

/** Absent OR empty header/query → null, never "" (auth.ts: "" would shadow the
 *  SSE query token through ?? and fail closed in a confusing way). */
const nz = (s: string | undefined): string | null => (s ? s : null);

/** Route → AuthClass map. Returns ONLY the five auth classes for the known §8
 *  surface; anything else maps to "unknown", which authorize() fails closed on
 *  (403 unknown_class) — an unmapped future route can never default open. */
function classify(method: string, path: string): string {
  if (method === "GET" && path === "/healthz") return "health";
  if (method === "POST") {
    if (path === "/api/ingest/cc" || path === "/api/ingest/pi") return "ingest";
    if (path === "/api/ingest") return "generic";
    if (path.startsWith("/api/admin/")) return "mutate";
    return "unknown";
  }
  if (method === "PUT" && path.startsWith("/api/pricing/")) return "mutate";
  if (method === "GET" && path.startsWith("/api/")) return "read";
  // §9: any other GET is a static-asset/SPA request — always allowed (loopback,
  // Host-guarded already happens for API; static carries no secrets). Non-GET
  // non-API stays "unknown" (fails closed).
  if (method === "GET") return "static";
  return "unknown";
}

// ───────────────────────────── helpers ─────────────────────────────

function clampInt(v: string | undefined, def: number, max: number): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) return def;
  return Math.min(n, max);
}

function todayUtcMidnightIso(nowMs: number): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

function parsePayloadInPlace(rows: Record<string, any>[]): void {
  for (const r of rows) {
    if (typeof r.payload === "string") {
      try { r.payload = JSON.parse(r.payload); } catch { /* keep raw string */ }
    }
  }
}

const EVENT_COLS =
  `id, event_id, source, source_app, session_id, agent_id, seq, ts, kind, name,
   model, tok_in, tok_out, tok_cache_r, tok_cache_w, cost_usd, cost_source, ingest_path, payload`;

/** SELECT freshly-committed rows by rowid for SSE fan-out (writer onFlush path). */
function rowsForIds(db: ArgusDb, ids: number[]): ({ id: number } & Record<string, unknown>)[] {
  const out: ({ id: number } & Record<string, unknown>)[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const qs = chunk.map(() => "?").join(",");
    out.push(...db.raw
      .query<{ id: number } & Record<string, unknown>, number[]>(
        `SELECT ${EVENT_COLS} FROM events WHERE id IN (${qs}) ORDER BY id`)
      .all(...chunk));
  }
  return out;
}

function gapsForSession(db: ArgusDb, sessionId: string): Record<string, unknown>[] {
  const rows = db.raw.query<Record<string, any>, [string]>(
    "SELECT id, source, session_id, from_ts, to_ts, reason, kinds_possibly_lost FROM gaps WHERE session_id = ? ORDER BY id DESC LIMIT 100"
  ).all(sessionId);
  for (const r of rows) {
    try { r.kinds_possibly_lost = JSON.parse(r.kinds_possibly_lost); } catch { /* keep raw */ }
  }
  return rows;
}

// ───────────────────────────── buildApp ─────────────────────────────

export function buildApp(db: ArgusDb, opts: BuildOpts): ArgusApp {
  const now = opts.now;
  const nowIso = (): string => new Date(now()).toISOString();

  const hub = new SseHub(db, opts.serverRunId);
  const derive = new Derive(db, now, opts.pidFresh);
  const seqTracker = new SeqTracker(db);
  const writer = new Writer(db, {
    ...opts.writerOpts,
    flushMs: opts.writerOpts?.flushMs ?? 20,
    onFlush: (r) => {
      if (r.rowids.length === 0) return; // all-duplicate batch: nothing new to fan out
      maintainFromRows(db, r.rowids);        // B11 — agents/tasks/title/branch from committed rows
      seqTracker.noteBatch(r.rowids);        // §6.4 — PI seq-hole gaps
      hub.broadcastEvents(rowsForIds(db, r.rowids));
      hub.broadcastSessions(enrichDeltas(db, derive.onInsert(r.sessionIds)));
    },
  });
  const pipeline = makePipeline(db, writer, { redactContent: opts.redactContent });

  const app = new Hono() as ArgusApp;

  // Uniform JSON error envelope: an unhandled throw in any handler/middleware
  // must never leak a stack or HTML error page. Logs the error object only —
  // no request URL/query string reaches the log line (§11.5).
  app.onError((err, c) => {
    console.error("argus api: unhandled", err);
    return c.json({ error: "internal" }, 500);
  });

  // JSON envelope for authorized-but-unrouted paths (e.g. GET /api/nope) —
  // API consumers should never see Hono's text/plain default 404.
  app.notFound((c) => c.json({ error: "not_found" }, 404));

  // ── CORS (ARGUS_CORS_ORIGIN) — registered BEFORE the auth middleware so the
  // OPTIONS preflight (which carries no token) is answered by cors() and never
  // reaches authorize(). Unset → no middleware at all: same-origin default.
  if (opts.corsOrigin) {
    app.use("/api/*", cors({ origin: opts.corsOrigin }));
  }

  // ── authority gate: classify route, authorize, refuse with status+why ──
  app.use("*", async (c, next) => {
    const path = c.req.path;
    const isStream = c.req.method === "GET" && path === "/api/stream";
    const result = authorize(
      {
        cls: classify(c.req.method, path) as AuthClass, // "unknown" fails closed in authorize
        host: nz(c.req.header("host")),
        header: nz(c.req.header("x-argus-token")) ?? nz(c.req.header("x-argus-ingest-token")),
        query: isStream ? nz(c.req.query("token")) : null,
        sse: isStream, // true ONLY on GET /api/stream
      },
      { adminToken: opts.adminToken, ingestToken: opts.ingestToken, demo: opts.demo }
    );
    if (!result.ok) return c.json({ error: result.why }, result.status);
    await next();
  });

  // §10.4: a degraded (disk-full) writer rejects writes up front with 507.
  const degradedGuard = (c: Context): Response | null =>
    writer.degraded ? c.json({ error: "storage_full", detail: writer.lastFlushError?.message ?? null }, 507) : null;

  const ingestResponse = (c: Context, r: IngestResult) => {
    const body = { accepted: r.accepted, rejected: r.rejected, dropped: r.dropped, errors: r.errors };
    return r.backpressure
      ? c.json(body, 503, { "Retry-After": "1" })  // §5.2 backpressure contract
      : c.json(body, 202);
  };

  const readJson = async (c: Context): Promise<{ ok: true; body: unknown } | { ok: false }> => {
    try { return { ok: true, body: await c.req.json() }; } catch { return { ok: false }; }
  };

  /** §11.3 ingest batch cap, checked on raw text BEFORE parsing. `.length`
   *  counts UTF-16 code units, not UTF-8 bytes — the same cheap consistent
   *  size estimate the writer uses for queue admission (writer.ts). */
  const readIngestBody = async (
    c: Context
  ): Promise<{ ok: true; body: unknown } | { ok: false; res: Response }> => {
    let text: string;
    try { text = await c.req.text(); }
    catch { return { ok: false, res: c.json({ error: "invalid_json" }, 400) }; }
    if (text.length > CAPS.batch) {
      db.bumpCounter("oversize_batches");
      return { ok: false, res: c.json({ error: "batch_too_large" }, 413) };
    }
    try { return { ok: true, body: JSON.parse(text) }; }
    catch { return { ok: false, res: c.json({ error: "invalid_json" }, 400) }; }
  };

  // ─────────────────────────── ingest routes ───────────────────────────

  app.post("/api/ingest/cc", async (c) => {
    const dg = degradedGuard(c); if (dg) return dg;
    const j = await readIngestBody(c);
    if (!j.ok) return j.res;
    const isRawHook =
      j.body !== null && typeof j.body === "object" && !Array.isArray(j.body) && !("kind" in (j.body as object));
    const env: unknown = isRawHook ? wrapRawCcHook(j.body as Record<string, unknown>, nowIso()) : j.body;
    stampCcCost(db, env); // §7: after wrap, before pipeline
    const r = pipeline.ingest([env]);
    if (r.accepted > 0) db.setMeta("last_cc_at", nowIso());
    return ingestResponse(c, r);
  });

  app.post("/api/ingest/pi", async (c) => {
    const dg = degradedGuard(c); if (dg) return dg;
    const j = await readIngestBody(c);
    if (!j.ok) return j.res;
    const items: unknown[] = Array.isArray((j.body as any)?.events) ? (j.body as any).events : [j.body];
    for (const it of items) {
      if (it !== null && typeof it === "object" && !Array.isArray(it) && (it as any).ingest_path == null) {
        (it as any).ingest_path = "ext"; // PI default ingest path
      }
    }
    const r = pipeline.ingest(items);
    if (r.accepted > 0) db.setMeta("last_pi_at", nowIso());
    return ingestResponse(c, r);
  });

  // Generic ingest: demo-gated by the auth middleware; no ext default, no meta stamp.
  app.post("/api/ingest", async (c) => {
    const dg = degradedGuard(c); if (dg) return dg;
    const j = await readIngestBody(c);
    if (!j.ok) return j.res;
    const items: unknown[] = Array.isArray((j.body as any)?.events) ? (j.body as any).events : [j.body];
    return ingestResponse(c, pipeline.ingest(items));
  });

  // ─────────────────────────── SSE stream (§8.2) ───────────────────────────

  /** §8.2's "cap a single replay batch + client paginates" is implemented as
   *  server-side paged full replay (500-row pages) bounded by the 1MB
   *  slow-client kill — same convergence guarantee, mechanism documented here. */
  app.get("/api/stream", (c) => {
    const cursorRaw = nz(c.req.header("last-event-id")) ?? nz(c.req.query("since"));
    const enc = new TextEncoder();
    let client: SseClient | null = null;
    let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
    const cleanup = (): void => {
      if (client !== null) { hub.removeClient(client); client = null; }
    };

    const stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          ctrl = controller;
          const sink: ClientSink = {
            // ClientSink CONTRACT (sse.ts): return false iff this write was queued
            // under backpressure. ByteLengthQueuingStrategy gives a real signal:
            // desiredSize = HWM - queued bytes, so desiredSize <= 0 after enqueue
            // means the consumer (Bun's response writer → client socket) is not
            // draining. desiredSize === null (errored stream) also reports false;
            // the next push's enqueue-throw is contained by pushToClient, which
            // reaps the client. The 1 MiB hub cap is therefore fully enforced.
            write: (text: string): boolean => {
              controller.enqueue(enc.encode(text));
              const d = controller.desiredSize;
              return d !== null && d > 0;
            },
            close: (): void => {
              try { controller.close(); } catch { /* already closed */ }
            },
          };
          client = hub.addClient(sink);
          // This whole block is synchronous, so no broadcast (flush-timer driven)
          // can interleave between hello, replay, and live registration.
          const hello = hub.helloFor(cursorRaw);
          hub.pushToClient(client, hub.helloFrame(hello));
          if (!hello.reset && cursorRaw !== null) {
            let cursor = Number(cursorRaw.trim());
            while (client !== null && !client.dead && Number.isFinite(cursor)) {
              const page = hub.replaySince(cursor, 500);
              for (const row of page) {
                hub.pushToClient(client, hub.eventFrame(row as EventRow & Record<string, unknown>));
              }
              if (page.length < 500) break;
              cursor = page[page.length - 1]?.id ?? NaN;
            }
          }
        },
        cancel: cleanup,
      },
      new ByteLengthQueuingStrategy({ highWaterMark: 64 * 1024 })
    );

    c.req.raw.signal.addEventListener("abort", () => {
      cleanup();
      try { ctrl?.close(); } catch { /* already closed */ }
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      },
    });
  });

  // ─────────────────────────── read routes ───────────────────────────

  app.get("/api/snapshot", (c) => {
    const sessions = db.raw.query<Record<string, unknown>, []>(
      `SELECT * FROM sessions
       ORDER BY CASE status WHEN 'needs_you' THEN 0 ELSE 1 END, last_event_at DESC
       LIMIT 100`
    ).all();
    const counts: Record<string, number> = {};
    for (const r of db.raw.query<{ status: string | null; n: number }, []>(
      "SELECT status, COUNT(*) AS n FROM sessions GROUP BY status").all()) {
      counts[r.status ?? "unknown"] = r.n;
    }
    // scans elected rows (ts can't seek through idx_events_elected_model_ts);
    // at scale add CREATE INDEX idx_events_elected_ts (elected, ts)
    const today = db.raw.query<Record<string, number>, [string]>(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd,
              COALESCE(SUM(tok_in + tok_out + tok_cache_r + tok_cache_w), 0) AS tok_total,
              COUNT(*) AS events
       FROM events WHERE elected = 1 AND ts >= ?`
    ).get(todayUtcMidnightIso(now()));
    const maxRowid = db.raw.query<{ m: number }, []>(
      "SELECT COALESCE(MAX(id), 0) AS m FROM events").get()?.m ?? 0;
    return c.json({ sessions, counts, today, max_rowid: maxRowid, gaps: openGaps(db) });
  });

  app.get("/api/sessions", (c) => {
    const where: string[] = [];
    const params: (string | number)[] = [];
    const add = (cond: string, v: string) => { where.push(cond); params.push(v); };
    const status = nz(c.req.query("status"));
    const source = nz(c.req.query("source"));
    const sourceApp = nz(c.req.query("app"));
    const q = nz(c.req.query("q"));
    const before = nz(c.req.query("before"));
    if (status) add("status = ?", status);
    if (source) add("source = ?", source);
    if (sourceApp) add("source_app = ?", sourceApp);
    if (q) {
      // Escape LIKE wildcards so a literal "%"/"_" in q can't match everything.
      const esc = q.replace(/[%_\\]/g, (m) => "\\" + m);
      where.push("(title LIKE ? ESCAPE '\\' OR session_id LIKE ? ESCAPE '\\')");
      params.push(`%${esc}%`, `%${esc}%`);
    }
    if (before) add("last_event_at < ?", before);
    const limit = clampInt(c.req.query("limit"), 50, 200);
    const sql = `SELECT * FROM sessions${where.length ? ` WHERE ${where.join(" AND ")}` : ""}
                 ORDER BY last_event_at DESC LIMIT ?`;
    const rows = db.raw.query<Record<string, unknown>, (string | number)[]>(sql).all(...params, limit);
    return c.json({ sessions: rows });
  });

  app.get("/api/sessions/:id", (c) => {
    const id = c.req.param("id");
    const session = db.raw.query<Record<string, unknown>, [string]>(
      "SELECT * FROM sessions WHERE session_id = ?").get(id);
    if (!session) return c.json({ error: "not_found" }, 404);
    const agents = db.raw.query<Record<string, unknown>, [string]>(
      "SELECT * FROM agents WHERE session_id = ?").all(id);
    const tasks = db.raw.query<Record<string, unknown>, [string]>(
      "SELECT * FROM tasks WHERE session_id = ?").all(id);
    return c.json({ session, agents, tasks, gaps: gapsForSession(db, id) });
  });

  app.get("/api/sessions/:id/events", (c) => {
    const id = c.req.param("id");
    const kinds = nz(c.req.query("kinds"))?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
    const limit = clampInt(c.req.query("limit"), 200, 1000);
    const beforeId = Number(c.req.query("before_id"));
    const where = ["session_id = ?"];
    const params: (string | number)[] = [id];
    if (kinds.length > 0) {
      where.push(`kind IN (${kinds.map(() => "?").join(",")})`);
      params.push(...kinds);
    }
    if (Number.isInteger(beforeId) && beforeId > 0) { where.push("id < ?"); params.push(beforeId); }
    const rows = db.raw.query<Record<string, any>, (string | number)[]>(
      `SELECT ${EVENT_COLS}, elected, received_at FROM events
       WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`
    ).all(...params, limit);
    parsePayloadInPlace(rows);
    return c.json({ events: rows });
  });

  // ─────────────────────────── usage + blocks (§7) ───────────────────────────

  const GROUP_KEYS: Record<string, string> = {
    day: "substr(ts,1,10)", model: "model", app: "source_app", session: "session_id",
  };

  app.get("/api/usage", (c) => {
    const from = nz(c.req.query("from"));
    const to = nz(c.req.query("to"));
    const group = nz(c.req.query("group")) ?? "day";
    const keyExpr = GROUP_KEYS[group];
    if (!keyExpr) return c.json({ error: "bad_group" }, 400);

    // ALL aggregates count elected=1 rows only (§5.3 quarantine stays out of totals).
    // scans elected rows (ts can't seek through idx_events_elected_model_ts);
    // at scale add CREATE INDEX idx_events_elected_ts (elected, ts)
    let where = "elected = 1";
    const params: string[] = [];
    if (from) { where += " AND ts >= ?"; params.push(from); }
    if (to) { where += " AND ts <= ?"; params.push(to); }

    const total = db.raw.query<Record<string, number>, string[]>(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd,
              COALESCE(SUM(tok_in), 0) AS tok_in, COALESCE(SUM(tok_out), 0) AS tok_out,
              COALESCE(SUM(tok_cache_r), 0) AS tok_cache_r, COALESCE(SUM(tok_cache_w), 0) AS tok_cache_w,
              COUNT(*) AS events
       FROM events WHERE ${where}`
    ).get(...params);
    const groups = db.raw.query<Record<string, unknown>, string[]>(
      `SELECT ${keyExpr} AS key, COALESCE(SUM(cost_usd), 0) AS cost_usd,
              COALESCE(SUM(tok_in + tok_out + tok_cache_r + tok_cache_w), 0) AS tok_total,
              COUNT(*) AS events
       FROM events WHERE ${where}
       GROUP BY ${keyExpr} ORDER BY ${group === "day" ? "key ASC" : "cost_usd DESC"}`
    ).all(...params);
    // Gap overlap with [from, to]: gap.to_ts >= from AND gap.from_ts <= to.
    const gapsInRange = db.raw.query<{ n: number }, (string | null)[]>(
      "SELECT COUNT(*) AS n FROM gaps WHERE (?1 IS NULL OR to_ts >= ?1) AND (?2 IS NULL OR from_ts <= ?2)"
    ).get(from, to)?.n ?? 0;

    return c.json({
      total,
      groups,
      incomplete: {
        unpriced_models: unpricedModels(db).length,
        unkeyed_usage_rows: Number(db.getMeta("unkeyed_usage_rows") ?? "0") || 0,
        gaps_in_range: gapsInRange,
      },
    });
  });

  app.get("/api/blocks", (c) => {
    const nowMs = now();
    const since = new Date(nowMs - 24 * 3600_000).toISOString();
    // scans elected rows (ts can't seek through idx_events_elected_model_ts);
    // at scale add CREATE INDEX idx_events_elected_ts (elected, ts)
    const events: UsageEvent[] = db.raw.query<{ ts: string; cost_usd: number | null }, [string]>(
      `SELECT ts, cost_usd FROM events
       WHERE elected = 1 AND (cost_usd IS NOT NULL OR tok_in + tok_out > 0) AND ts >= ?`
    ).all(since);
    const midnight = todayUtcMidnightIso(nowMs);
    return c.json({
      current: currentBlock(events, nowMs),
      today: computeBlocks(events.filter((e) => e.ts >= midnight)),
    });
  });

  // ─────────────────────────── pricing ───────────────────────────

  app.get("/api/pricing", (c) => {
    const rows = db.raw.query<Record<string, unknown>, []>(
      `SELECT pattern, provider, match_kind, in_per_mtok, out_per_mtok,
              cache_r_per_mtok, cache_w_per_mtok, context_window, updated_at
       FROM model_pricing ORDER BY pattern`
    ).all();
    return c.json({ pricing: rows });
  });

  app.put("/api/pricing/:pattern", async (c) => {
    const pattern = c.req.param("pattern");
    const j = await readJson(c);
    if (!j.ok) return c.json({ error: "invalid_json" }, 400);
    const b = j.body as Record<string, any>;
    const rate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
    const valid =
      b !== null && typeof b === "object" &&
      typeof b.provider === "string" && b.provider !== "" &&
      (b.match_kind === "exact" || b.match_kind === "prefix") &&
      rate(b.in_per_mtok) && rate(b.out_per_mtok) && rate(b.cache_r_per_mtok) && rate(b.cache_w_per_mtok) &&
      (b.context_window == null || rate(b.context_window));
    if (!valid) return c.json({ error: "invalid_pricing" }, 400);
    const row: PricingRow = {
      pattern,
      provider: b.provider,
      match_kind: b.match_kind,
      in_per_mtok: b.in_per_mtok,
      out_per_mtok: b.out_per_mtok,
      cache_r_per_mtok: b.cache_r_per_mtok,
      cache_w_per_mtok: b.cache_w_per_mtok,
      context_window: b.context_window ?? null,
    };
    seedPricing(db, [row]);
    return c.json({ ok: true, pattern });
  });

  // ─────────────────────────── filters / status / health ───────────────────────────

  app.get("/api/filters", (c) => {
    const apps = db.raw.query<{ source_app: string }, []>(
      "SELECT DISTINCT source_app FROM events WHERE source_app IS NOT NULL AND source_app != '' ORDER BY source_app"
    ).all().map((r) => r.source_app);
    const sessions = db.raw.query<{ session_id: string }, []>(
      "SELECT session_id FROM sessions ORDER BY last_event_at DESC LIMIT 100"
    ).all().map((r) => r.session_id);
    const kinds = db.raw.query<{ kind: string }, []>(
      "SELECT DISTINCT kind FROM events WHERE kind IS NOT NULL ORDER BY kind"
    ).all().map((r) => r.kind);
    return c.json({ apps, sessions, kinds });
  });

  app.get("/api/status", (c) => {
    const counter = (k: string): number => Number(db.getMeta(k) ?? "0") || 0;
    const pageCount = (db.raw.query("PRAGMA page_count").get() as any)?.page_count ?? 0;
    const pageSize = (db.raw.query("PRAGMA page_size").get() as any)?.page_size ?? 0;
    let walBytes: number | null = null;
    try { walBytes = statSync(`${db.raw.filename}-wal`).size; } catch { walBytes = null; }
    const weekAgo = new Date(now() - 7 * 86400_000).toISOString();
    const eventsPerDay = db.raw.query<{ day: string; n: number }, [string]>(
      "SELECT substr(ts,1,10) AS day, COUNT(*) AS n FROM events WHERE ts >= ? GROUP BY day ORDER BY day"
    ).all(weekAgo);
    const dbBytes = pageCount * pageSize;
    const backupBytes = opts.backupDir ? dirSize(opts.backupDir) : 0;
    const softLimit = opts.diskSoftLimitBytes ?? null;
    // projected_days is a ROUGH, deliberately-PESSIMISTIC floor: with no historical
    // size series we approximate daily growth as total-DB-bytes spread over the days
    // that had events this week — which OVERESTIMATES growth for any DB older than a
    // week (it treats the whole DB as one week's accrual), so the projection warns
    // EARLY, never late. With zero recent events we have no growth signal at all →
    // project null (unknown) rather than reporting the whole DB as "one day".
    const daysWithEvents = eventsPerDay.length;
    const perDayBytes = daysWithEvents > 0 ? Math.floor(dbBytes / daysWithEvents) : 0;
    const projectedDays = daysWithEvents > 0
      ? projectedDaysToLimit(dbBytes + backupBytes, softLimit, perDayBytes)
      : null;
    return c.json({
      counters: {
        scrubbed_values: counter("scrubbed_values"),
        unkeyed_usage_rows: counter("unkeyed_usage_rows"),
        ingest_failed_events: counter("ingest_failed_events"),
        oversize_batches: counter("oversize_batches"),
        parser_malformed_lines: counter("parser_malformed_lines"),
        parser_unmapped_lines: counter("parser_unmapped_lines"),
        parser_oversize_lines: counter("parser_oversize_lines"),
        parser_identity_mismatch: counter("parser_identity_mismatch"),
        tailer_file_errors: counter("tailer_file_errors"),
      },
      unpriced_models: unpricedModels(db),
      gaps: openGaps(db),
      db: { size_bytes: pageCount * pageSize, wal_bytes: walBytes },
      disk: {
        db_bytes: dbBytes,
        wal_bytes: walBytes,
        backup_bytes: backupBytes,
        soft_limit_bytes: softLimit,
        projected_days: projectedDays,
      },
      backup: {
        last_backup_at: db.getMeta("last_backup_at"),
        last_backup_ok: db.getMeta("last_backup_ok") === "1" ? true : (db.getMeta("last_backup_ok") === "0" ? false : null),
        last_backup_error: db.getMeta("last_backup_error"),
      },
      events_per_day: eventsPerDay,
      tailer: opts.tailerStats?.() ?? { watched: 0, lagMs: null, paused: false, overflow: 0 },
      writer: { depth: writer.depth(), bytes: writer.bytes(), lastFlushError: writer.lastFlushError, degraded: writer.degraded },
      schema_rev: db.getMeta("schema_rev"),
    });
  });

  app.get("/healthz", (c) => {
    // The meta reads ARE the db liveness probe — every read this handler does
    // must sit inside the try, or a dead db throws while building the body and
    // turns the intended 503 into onError's generic 500.
    let dbOk = true;
    let lastCcAt: string | null = null;
    let lastPiAt: string | null = null;
    try {
      lastCcAt = db.getMeta("last_cc_at");
      lastPiAt = db.getMeta("last_pi_at");
    } catch { dbOk = false; }
    return c.json({
      ok: dbOk,
      db: dbOk,
      tailer: opts.tailerStats?.() ?? { watched: 0, lagMs: null, paused: false, overflow: 0 },
      ingest: { lastCcAt, lastPiAt },
      version: "0.1.0",
    }, dbOk ? 200 : 503); // a dead db is NOT healthy — probes need the 503
  });

  // ─────────────────────────── admin (§5.4) ───────────────────────────

  app.post("/api/admin/prune", (c) => {
    const daysRaw = c.req.query("days");
    const days = Number(daysRaw);
    if (!daysRaw || !Number.isFinite(days) || days <= 0) return c.json({ error: "bad_days" }, 400);
    const cutoff = new Date(now() - days * 86400_000).toISOString();
    const result = pruneOldEvents(db, cutoff);
    // Checkpoint OUTSIDE the prune transaction (it cannot run inside one).
    db.raw.query("PRAGMA wal_checkpoint(TRUNCATE)").get();
    return c.json(result);
  });

  // ─────────────────────── static SPA (§9) — MUST be last ───────────────────────
  if (opts.staticDir) {
    const root = opts.staticDir;
    app.get("*", (c) => {
      // API paths are owned by the routes above; an unmatched /api/* (or the
      // health path) must fall through to notFound()'s JSON 404, NOT the SPA
      // index.html fallback — a missing API endpoint is never a client route.
      const path = c.req.path;
      if (path === "/healthz" || path === "/api" || path.startsWith("/api/")) {
        return c.notFound();
      }
      const hit = resolveStatic(root, path);
      if (hit === "escape") return c.json({ error: "forbidden" }, 403);
      if (hit === null) return c.json({ error: "not_found" }, 404);
      // hit.bytes is `new Uint8Array(readFileSync(...))` → byteOffset 0 and
      // byteLength === buffer length, so `.buffer` is exactly the file bytes.
      // The cast satisfies Hono 4.12's body() overload (it wants Uint8Array<
      // ArrayBuffer>, not the readFileSync Buffer's ArrayBufferLike).
      return c.body(hit.bytes.buffer as ArrayBuffer, 200, {
        "Content-Type": hit.contentType,
        "Cache-Control": hit.fallback || hit.contentType.startsWith("text/html")
          ? "no-cache"
          : "public, max-age=31536000, immutable",
      });
    });
  }

  app.ctx = { writer, derive, hub, pipeline };
  return app;
}
