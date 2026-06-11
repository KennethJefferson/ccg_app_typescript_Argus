# ARGUS Core (Plan 1 of 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The headless ARGUS server engine — canonical envelope, SQLite storage with the money-election spine, total status machine, cost/block engine, authority-gated REST + SSE API — fully testable with `bun test` and curl, no UI/Docker/host-capture required.

**Architecture:** One Bun process: ingest (HTTP) feeds a shared pipeline (validate → normalize → scrub → cap → elect → enqueue) into a single serialized SQLite writer; a derive engine recomputes session status on insert + 5s sweep; SSE fans out events (rowid cursor) and session frames (session_version). Everything testable as pure functions + an in-memory/tmp DB.

**Tech Stack:** Bun 1.3.x (bun:sqlite, bun test), Hono, Zod. TypeScript ESM. Windows-native dev (no Docker needed for this plan).

**Normative spec:** `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__solutions\argus\design\DESIGN.md` (v2, VETTED). Tasks cite sections as `§N`. Where this plan and DESIGN.md conflict, DESIGN.md wins — flag the conflict, don't silently pick.

**Roadmap context (not this plan):** Plan 2 = capture plane (parsers/tailer/shim/extension/installers, §3, §4.2a, §6.4-emission). Plan 3 = UI (§9). Plan 4 = ops (Docker/batch/verify.bat/egress smoke, §10). This plan stubs nothing for them — it just doesn't include them.

---

## App location & conventions

- App root: `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__solutions\argus\app\`
  (all paths below are relative to it; `design/` and `plans/` are siblings)
- Git: the app root gets its own repo (`git init`) in Task 0. Commit after every task (or finer, per steps). Message style: `feat(core): …` / `test(core): …`.
- Every test uses a **fresh tmp DB** (`test/helpers.ts`) — never a shared file.
- Pure functions take `nowMs: number` — no `Date.now()` inside logic (testability; same discipline the design demands of the status machine).
- Run all tests: `bun test` (from app root). Run one file: `bun test test/election.test.ts`.

## File structure (locked here)

```
app/
  package.json  tsconfig.json  .gitignore  README.md
  src/
    types.ts        # §4.1/§4.2: kinds, envelope type, Zod schemas, ACTIVITY_KINDS
    config.ts       # §10.3 env parsing with defaults
    db.ts           # §5.1 DDL verbatim, additive migrations, meta helpers
    caps.ts         # §11.3 truncateToBytes + per-field caps
    scrub.ts        # §11.5 secrets scrubber
    election.ts     # §5.3 nat_key + msg_index UPSERT + election/flip
    writer.ts       # §5.2 serialized writer queue, txn batching, backpressure
    pipeline.ts     # §2 shared ingest pipeline (validate→normalize→scrub→cap→enqueue; election inside writer txn)
    order.ts        # §6.1 logical-order comparator (seq else ts, tiebreak received_at)
    status.ts       # §6.1 total status machine (pure)
    derive.ts       # builds SessionView from DB, applies status, bumps session_version, rollups (§6.3), context (§6.2)
    cost.ts         # §7 pricing lookup (variant guard) + per-event cost compute
    blocks.ts       # §7 5h-block algorithm (UTC), burn, projection
    gaps.ts         # §6.4 gaps table access + collector-restart gap detection
    auth.ts         # §8.1 capability matrix middleware + Host guard
    sse.ts          # §8.2 stream manager (hello/reset, rowid replay, session frames, slow-client)
    api.ts          # §8 all routes on Hono
    server.ts       # entrypoint wiring
  scripts/
    seed-demo.ts    # §10.2 demo fleet poster (3 sessions, needs_you, subagent tree, costs, a gap)
  fixtures/
    pricing-seed.json   # vendored pricing snapshot (pattern rows incl. [1m] variants)
  test/
    helpers.ts  types.test.ts  db.test.ts  caps.test.ts  scrub.test.ts  election.test.ts
    writer.test.ts  pipeline.test.ts  order.test.ts  status.test.ts  derive.test.ts
    cost.test.ts  blocks.test.ts  gaps.test.ts  auth.test.ts  sse.test.ts  api.test.ts
```

---

### Task 0: Scaffold + git + smoke test

**Files:** Create `package.json`, `tsconfig.json`, `.gitignore`, `test/smoke.test.ts`

- [ ] **Step 1: Create app dir, git init, package.json**

```jsonc
// package.json
{
  "name": "argus",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "bun --watch src/server.ts",
    "start": "bun src/server.ts",
    "test": "bun test",
    "seed": "bun scripts/seed-demo.ts"
  },
  "dependencies": { "hono": "^4", "zod": "^3" }
}
```

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "target": "ESNext", "module": "ESNext", "moduleResolution": "bundler",
    "strict": true, "noUncheckedIndexedAccess": true, "skipLibCheck": true,
    "types": ["bun-types"]
  },
  "include": ["src", "test", "scripts"]
}
```

`.gitignore`: `node_modules/`, `*.db`, `*.db-wal`, `*.db-shm`, `.env`

Run: `git init && bun install && bun add -d bun-types`

- [ ] **Step 2: Smoke test** — `test/smoke.test.ts`:

```ts
import { test, expect } from "bun:test";
test("bun:sqlite works on this machine", () => {
  const { Database } = require("bun:sqlite");
  const db = new Database(":memory:");
  db.run("CREATE TABLE t(x)"); db.run("INSERT INTO t VALUES (1)");
  expect(db.query("SELECT x FROM t").get()).toEqual({ x: 1 });
});
```

Run: `bun test` → Expected: 1 pass.

- [ ] **Step 3: Commit** — `git add -A && git commit -m "chore(core): scaffold bun app"`

---

### Task 1: types.ts — kinds, envelope, Zod schemas

**Files:** Create `src/types.ts`, `test/types.test.ts`

- [ ] **Step 1: Failing test** (`test/types.test.ts`):

```ts
import { test, expect } from "bun:test";
import { KINDS, ACTIVITY_KINDS, EnvelopeSchema, IngestBatchSchema } from "../src/types";

test("kind enum is the §4.2 set of 25 (24 + gap)", () => {
  expect(KINDS.length).toBe(25);
  for (const k of ["session_start","permission_decision","heartbeat","custom","gap"]) expect(KINDS).toContain(k);
});
test("ACTIVITY_KINDS excludes heartbeat, gap, notification (§6.1)", () => {
  for (const k of ["heartbeat","gap","notification"]) expect(ACTIVITY_KINDS.has(k)).toBe(false);
  expect(ACTIVITY_KINDS.has("tool_start")).toBe(true);
});
test("EnvelopeSchema: minimal valid envelope parses; bad kind rejects", () => {
  const min = { source: "cc", session_id: "s1", ts: "2026-06-10T12:00:00.000Z", kind: "user_prompt", payload: {} };
  expect(EnvelopeSchema.parse(min).schema_version).toBe(1);       // defaulted
  expect(EnvelopeSchema.parse(min).event_id).toMatch(/^[0-9a-f-]{36}$/); // server-generated uuid
  expect(() => EnvelopeSchema.parse({ ...min, kind: "nope" })).toThrow();
  expect(() => EnvelopeSchema.parse({ ...min, source: "xx" })).toThrow();
});
test("usage defaults + cost_source enum incl. unpriced (§4.1)", () => {
  const e = EnvelopeSchema.parse({ source:"pi", session_id:"s", ts:"2026-06-10T00:00:00Z", kind:"assistant_message",
    payload:{}, usage:{ input: 10, cost_usd: 0.01, cost_source: "reported" } });
  expect(e.usage.output).toBe(0);
  expect(() => EnvelopeSchema.parse({ source:"pi", session_id:"s", ts:"x", kind:"stop", payload:{},
    usage:{ cost_source:"guessed" } })).toThrow();
});
test("IngestBatchSchema accepts {events:[...]} and a bare envelope", () => {
  const e = { source:"cc", session_id:"s", ts:"2026-06-10T00:00:00Z", kind:"stop", payload:{} };
  expect(IngestBatchSchema.parse(e).events.length).toBe(1);
  expect(IngestBatchSchema.parse({ events:[e,e] }).events.length).toBe(2);
});
```

Run: `bun test test/types.test.ts` → FAIL (module not found).

- [ ] **Step 2: Implement `src/types.ts`** — complete code:

```ts
import { z } from "zod";

export const KINDS = [
  "session_start","session_end","agent_start","agent_end","turn_start","turn_end",
  "user_prompt","assistant_message","thinking","tool_start","tool_end",
  "permission_request","permission_decision","notification","stop",
  "subagent_start","subagent_stop","task_update","compaction","model_change",
  "branch_nav","error","heartbeat","custom","gap",
] as const;
export type Kind = (typeof KINDS)[number];

// §6.1: activity = everything except liveness/markers/attention-prompts
export const ACTIVITY_KINDS: ReadonlySet<Kind> = new Set(
  KINDS.filter(k => !["heartbeat","gap","notification"].includes(k))
) as Set<Kind>;

export const UsageSchema = z.object({
  input: z.number().int().nonnegative().default(0),
  output: z.number().int().nonnegative().default(0),
  cache_read: z.number().int().nonnegative().default(0),
  cache_write: z.number().int().nonnegative().default(0),
  cost_usd: z.number().nullable().default(null),
  cost_source: z.enum(["reported","computed","unpriced"]).nullable().default(null),
}).default({});

export const EnvelopeSchema = z.object({
  event_id: z.string().uuid().default(() => crypto.randomUUID()),
  schema_version: z.literal(1).default(1),
  source: z.enum(["cc","pi"]),
  source_app: z.string().default(""),
  session_id: z.string().min(1),
  agent_id: z.string().nullable().default(null),
  parent_agent_id: z.string().nullable().default(null),
  seq: z.number().int().positive().nullable().default(null),
  ts: z.string().min(1),                       // ISO-8601; normalize/validate in pipeline
  kind: z.enum(KINDS),
  name: z.string().default(""),
  payload: z.record(z.unknown()).default({}),
  model: z.string().nullable().default(null),
  provider: z.string().nullable().default(null),
  cwd: z.string().default(""),
  usage: UsageSchema,
  ingest_path: z.enum(["hook","ext","tail"]).default("hook"),
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

export const IngestBatchSchema = z.preprocess(
  (v) => (v && typeof v === "object" && "events" in (v as any)) ? v
       : Array.isArray(v) ? { events: v } : { events: [v] },
  z.object({ events: z.array(EnvelopeSchema).min(1) })
);
export type SessionStatus = "needs_you"|"working"|"idle"|"done"|"error"|"unknown";
```

- [ ] **Step 3: Run** `bun test test/types.test.ts` → PASS.
- [ ] **Step 4: Commit** — `git commit -am "feat(core): canonical envelope types + zod schemas (§4)"`

---

### Task 2: config.ts — env with defaults (§10.3)

**Files:** Create `src/config.ts`, `test/config.test.ts`

- [ ] **Step 1: Failing test:**

```ts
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
```

- [ ] **Step 2: Implement** `loadConfig(env: Record<string,string|undefined>)` returning exactly those fields (`ARGUS_DB` is this plan's addition for testability; Docker sets it to `/data/argus.db` in Plan 4). Flags: `"1"|"true"` → true. Numbers: `parseInt`, fall back to default on NaN.
- [ ] **Step 3: Run → PASS. Commit** `feat(core): env config (§10.3)`

---

### Task 3: db.ts — DDL, migrations, meta (§5.1)

**Files:** Create `src/db.ts`, `test/db.test.ts`, `test/helpers.ts`

- [ ] **Step 1: `test/helpers.ts`** (no test yet — shared infra):

```ts
import { mkdtempSync } from "fs"; import { tmpdir } from "os"; import { join } from "path";
import { openDb, type ArgusDb } from "../src/db";
export function tmpDb(): ArgusDb { return openDb(join(mkdtempSync(join(tmpdir(), "argus-")), "t.db")); }
export function mkEnv(over: Partial<Record<string, unknown>> = {}) {
  return { source:"cc", session_id:"s1", ts:"2026-06-10T12:00:00.000Z", kind:"user_prompt", payload:{}, ...over };
}
```

- [ ] **Step 2: Failing test (`test/db.test.ts`):**

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
test("schema creates all §5.1 tables + indexes; idempotent reopen", () => {
  const db = tmpDb();
  const tables = db.raw.query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").values().flat();
  for (const t of ["events","msg_index","sessions","agents","tasks","model_pricing","tail_state","gaps","meta"])
    expect(tables).toContain(t);
  expect(db.getMeta("schema_rev")).toBe("1");
  db.migrate(); // re-run = no-op
  expect(db.raw.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
});
test("events: UNIQUE(source,session_id,seq) ignores dupes; event_id unique", () => {
  const db = tmpDb();
  const ins = () => db.insertEventRaw({ event_id: crypto.randomUUID(), source:"cc", session_id:"s", seq:1,
    ts:"2026-06-10T00:00:00Z", kind:"stop", payload:"{}" });
  ins(); ins(); // second is OR IGNORE no-op
  expect(db.raw.query("SELECT COUNT(*) c FROM events").get()).toEqual({ c: 1 });
});
```

- [ ] **Step 3: Implement `src/db.ts`.** DDL is **verbatim DESIGN.md §5.1** (all 9 tables + the listed indexes, incl. `elected INT NOT NULL DEFAULT 0`, `session_version`, `attention_inferred`, `msg_index`, `gaps`). Structure:

```ts
import { Database } from "bun:sqlite";
export class ArgusDb {
  constructor(public raw: Database) {}
  migrate(): void { /* PRAGMA journal_mode=WAL; synchronous=NORMAL; CREATE TABLE IF NOT EXISTS …; CREATE INDEX IF NOT EXISTS …; additive ALTERs guarded by PRAGMA table_info; setMeta('schema_rev','1') */ }
  getMeta(k: string): string | null { /* SELECT */ }
  setMeta(k: string, v: string): void { /* UPSERT */ }
  bumpCounter(k: string, by = 1): void { /* meta counter UPSERT */ }
  insertEventRaw(row: Record<string, unknown>): number | null { /* INSERT OR IGNORE → rowid or null when ignored */ }
}
export function openDb(path: string): ArgusDb { const db = new ArgusDb(new Database(path)); db.migrate(); return db; }
```

`insertEventRaw` inserts ONLY given columns (others default); returns `lastInsertRowid` or null if the OR IGNORE matched (`changes === 0`).

- [ ] **Step 4: Run → PASS. Commit** `feat(core): sqlite schema + migrations (§5.1)`

---

### Task 4: caps.ts + scrub.ts (§11.3, §11.5)

**Files:** Create `src/caps.ts`, `src/scrub.ts`, `test/caps.test.ts`, `test/scrub.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
// test/caps.test.ts
import { test, expect } from "bun:test";
import { truncateToBytes, capPayload, CAPS } from "../src/caps";
test("truncateToBytes is byte-aware (multibyte safe) and suffixes", () => {
  const s = "é".repeat(100);                       // 200 bytes utf8
  const t = truncateToBytes(s, 50);
  expect(new TextEncoder().encode(t).length).toBeLessThanOrEqual(50 + 40); // content ≤50 + suffix
  expect(t).toMatch(/…\[truncated \d+ bytes\]$/);
  expect(truncateToBytes("short", 50)).toBe("short");
});
test("capPayload caps text/args/results fields per §11.3", () => {
  const big = "x".repeat(40_000);
  const p = capPayload({ prompt: big, tool_input: { args: big }, tool_response: big, note: "ok" });
  expect((p.prompt as string).length).toBeLessThan(33_000);
  expect(JSON.stringify(p.tool_input).length).toBeLessThan(17_000);
  expect((p.tool_response as string).length).toBeLessThan(33_000);
  expect(p.note).toBe("ok");
  expect(CAPS.text).toBe(32_000); expect(CAPS.args).toBe(16_000); expect(CAPS.results).toBe(32_000);
});

// test/scrub.test.ts
import { test as t2, expect as e2 } from "bun:test";
import { scrub } from "../src/scrub";
t2("masks values of secret-looking keys, recursively, counting", () => {
  const { value, count } = scrub({ api_key: "sk-123", nested: { Authorization: "Bearer x", ok: 1 }, arr: [{ password: "p" }] });
  e2((value as any).api_key).toBe("***");
  e2((value as any).nested.Authorization).toBe("***");
  e2((value as any).nested.ok).toBe(1);
  e2((value as any).arr[0].password).toBe("***");
  e2(count).toBe(3);
});
```

- [ ] **Step 2: Implement.** `truncateToBytes(s, max)`: encode, slice at max (back off to a UTF-8 boundary), decode, append `…[truncated N bytes]` where N = original−kept. `capPayload(payload)`: caps keys matching text fields (`prompt`,`content`,`text`,`message`) at `CAPS.text`; `tool_input`/`args`/`input` (stringified length check, truncate the JSON string and store as `{__truncated:true, head:<string>}` if it was an object) at `CAPS.args`; `tool_response`/`result`/`output` at `CAPS.results`. `scrub(value)`: walk objects/arrays; key regex `/token|secret|password|api[-_]?key|authorization/i` → value `"***"` (count++). Returns `{value, count}` (mutates a deep copy, not the input).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): byte caps + secrets scrubber (§11.3, §11.5)`

---

### Task 5: election.ts — the money spine (§5.3) ★ most-grilled contract

**Files:** Create `src/election.ts`, `test/election.test.ts`

- [ ] **Step 1: Failing tests — these ARE the §5.3 overlap fixtures:**

```ts
import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { natKeyOf, ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

const cc = (over: any) => EnvelopeSchema.parse(mkEnv({ kind:"assistant_message", ...over }));

test("natKeyOf: cc message id; pi responseId-else-id; null when absent", () => {
  expect(natKeyOf(cc({ payload:{ message:{ id:"m1" } } }))).toContain("m1");
  expect(natKeyOf(cc({ source:"pi", payload:{ responseId:"r1", id:"i1" } }))).toContain("r1");
  expect(natKeyOf(cc({ source:"pi", payload:{ id:"i1" } }))).toContain("i1");
  expect(natKeyOf(cc({ payload:{} }))).toBeNull();
});

function elected(db: any) {
  return db.raw.query("SELECT event_id, elected, cost_usd FROM events ORDER BY id").all();
}

test("push-first then tail: tail (usage-bearing) wins; push demoted; totals not doubled", () => {
  const db = tmpDb();
  const push = cc({ ingest_path:"hook", seq:1, payload:{ message:{ id:"m1" } } });            // no usage
  const tail = cc({ ingest_path:"tail", seq:null, payload:{ message:{ id:"m1" } },
                    usage:{ input:100, output:5, cache_read:0, cache_write:0, cost_usd:0.02, cost_source:"computed" } });
  ingestWithElection(db, push); ingestWithElection(db, tail);
  const rows = elected(db);
  expect(rows.filter((r:any) => r.elected === 1).length).toBe(1);
  expect(rows.find((r:any) => r.elected === 1)!.cost_usd).toBe(0.02);
});

test("tail-first then push converges to the SAME winner (order independence)", () => {
  const a = tmpDb(); const b = tmpDb();
  const push = cc({ ingest_path:"hook", seq:1, payload:{ message:{ id:"m1" } } });
  const tail = cc({ ingest_path:"tail", payload:{ message:{ id:"m1" } }, usage:{ input:1, output:1, cache_read:0, cache_write:0, cost_usd:0.01, cost_source:"computed" } });
  ingestWithElection(a, push); ingestWithElection(a, structuredClone(tail));
  ingestWithElection(b, structuredClone(tail)); ingestWithElection(b, push);
  const win = (db:any) => db.raw.query("SELECT event_id FROM events WHERE elected=1").get().event_id;
  expect(win(a)).toBe(win(b));
});

test("both usage-less: push elected over tail; single member elected immediately", () => {
  const db = tmpDb();
  const tail = cc({ ingest_path:"tail", payload:{ message:{ id:"m2" } } });
  ingestWithElection(db, tail);
  expect(elected(db)[0].elected).toBe(1);                                   // lone member counts
  ingestWithElection(db, cc({ ingest_path:"hook", seq:2, payload:{ message:{ id:"m2" } } }));
  const rows = db.raw.query("SELECT ingest_path, elected FROM events ORDER BY id").all() as any[];
  expect(rows.find(r => r.ingest_path === "hook")!.elected).toBe(1);        // push wins, tail demoted
  expect(rows.find(r => r.ingest_path === "tail")!.elected).toBe(0);
});

test("unkeyed usage row is QUARANTINED (elected=0) and counted in meta (§5.3)", () => {
  const db = tmpDb();
  ingestWithElection(db, cc({ payload:{}, usage:{ input:9, output:9, cache_read:0, cache_write:0, cost_usd:9, cost_source:"computed" } }));
  expect(elected(db)[0].elected).toBe(0);
  expect(Number(db.getMeta("unkeyed_usage_rows"))).toBe(1);
});

test("unkeyed NON-usage row is elected (it's the only representation; counts aren't money)", () => {
  const db = tmpDb();
  ingestWithElection(db, cc({ kind:"stop", payload:{} }));
  expect(elected(db)[0].elected).toBe(1);
});

test("replay of same push (source,session,seq) is a no-op", () => {
  const db = tmpDb();
  const e = cc({ seq: 7, payload:{ message:{ id:"m3" } } });
  ingestWithElection(db, e); ingestWithElection(db, structuredClone(e));
  expect(db.raw.query("SELECT COUNT(*) c FROM events").get()).toEqual({ c: 1 });
});
```

- [ ] **Step 2: Run → FAIL. Implement `src/election.ts`:**

```ts
import { createHash } from "crypto";
import type { Envelope } from "./types";
import type { ArgusDb } from "./db";

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

export function natKeyOf(e: Envelope): string | null {
  const p = e.payload as any;
  const natId = e.source === "cc"
    ? p?.message?.id ?? p?.id ?? null
    : p?.responseId ?? p?.message?.id ?? p?.id ?? null;
  return natId ? sha1(`${e.source}|${e.session_id}|${natId}`) : null;
}
const hasUsage = (e: Envelope) =>
  e.usage.input + e.usage.output + e.usage.cache_read + e.usage.cache_write > 0 || e.usage.cost_usd != null;

/** Insert + elect in ONE transaction. Returns inserted rowid (null when idempotent-ignored). */
export function ingestWithElection(db: ArgusDb, e: Envelope): number | null {
  // tail event_id determinism is the PARSER's job (Plan 2); here event_id is already final.
  return db.raw.transaction(() => {
    const rowid = db.insertEventRaw(rowOf(e));     // INSERT OR IGNORE (seq + event_id uniques)
    if (rowid === null) return null;
    const nk = natKeyOf(e);
    if (nk === null) {
      if (hasUsage(e)) { db.bumpCounter("unkeyed_usage_rows"); /* stays elected=0 */ }
      else db.raw.run("UPDATE events SET elected=1 WHERE id=?", [rowid]);
      return rowid;
    }
    // UPSERT membership
    db.raw.run(`INSERT INTO msg_index(nat_key, source, session_id, updated_at) VALUES (?,?,?,datetime('now'))
                ON CONFLICT(nat_key) DO NOTHING`, [nk, e.source, e.session_id]);
    db.raw.run(`UPDATE msg_index SET ${e.ingest_path === "tail" ? "tail_event_id" : "push_event_id"}=?,
                usage_present=usage_present OR ?, updated_at=datetime('now') WHERE nat_key=?`,
               [e.event_id, hasUsage(e) ? 1 : 0, nk]);
    electKey(db, nk);                              // deterministic, order-independent
    return rowid;
  })();
}

/** §5.3 rule: usage-bearing member wins; tie → push wins; lone member wins. Flip clears old winner. */
export function electKey(db: ArgusDb, nk: string): void {
  const m = db.raw.query("SELECT push_event_id, tail_event_id, elected_event_id FROM msg_index WHERE nat_key=?").get(nk) as any;
  if (!m) return;
  const fetch = (id: string | null) => id
    ? db.raw.query("SELECT event_id, (tok_in+tok_out+tok_cache_r+tok_cache_w > 0 OR cost_usd IS NOT NULL) AS u FROM events WHERE event_id=?").get(id) as any
    : null;
  const push = fetch(m.push_event_id), tail = fetch(m.tail_event_id);
  const winner =
    push && tail ? (Number(tail.u) && !Number(push.u) ? tail : push)   // usage beats none; tie → push
    : push ?? tail;
  if (!winner || winner.event_id === m.elected_event_id) {
    if (winner && m.elected_event_id === winner.event_id) return;      // already elected
  }
  if (m.elected_event_id && m.elected_event_id !== winner?.event_id)
    db.raw.run("UPDATE events SET elected=0 WHERE event_id=?", [m.elected_event_id]);
  if (winner) {
    db.raw.run("UPDATE events SET elected=1 WHERE event_id=?", [winner.event_id]);
    db.raw.run("UPDATE msg_index SET elected_event_id=? WHERE nat_key=?", [winner.event_id, nk]);
  }
}
```

`rowOf(e)` maps envelope → column record (usage → `tok_*`/`cost_usd`/`cost_source`, payload → `JSON.stringify`). Lives in election.ts or db.ts — implementer's choice, exported for pipeline.ts.

- [ ] **Step 3: Run → PASS** (fix until). The order-independence test is the one that catches subtle bugs — if it fails, the election is reading insertion order somewhere.
- [ ] **Step 4: Commit** `feat(core): money election spine + unkeyed quarantine (§5.3)`

---

### Task 6: order.ts + writer.ts (§6.1 ordering, §5.2 writer)

**Files:** Create `src/order.ts`, `src/writer.ts`, `test/order.test.ts`, `test/writer.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
// test/order.test.ts
import { test, expect } from "bun:test";
import { logicalCompare } from "../src/order";
test("seq beats ts when both present; ts else; received_at tiebreak (§6.1)", () => {
  const a = { seq: 2, ts: "2026-06-10T00:00:01Z", received_at: "r1" };
  const b = { seq: 1, ts: "2026-06-10T00:00:09Z", received_at: "r2" };
  expect(logicalCompare(a, b)).toBeGreaterThan(0);            // seq wins despite later ts on b
  const c = { seq: null, ts: "2026-06-10T00:00:01Z", received_at: "r1" };
  const d = { seq: null, ts: "2026-06-10T00:00:02Z", received_at: "r0" };
  expect(logicalCompare(c, d)).toBeLessThan(0);               // ts
  expect(logicalCompare({ ...c }, { ...c, received_at: "r2" })).toBeLessThan(0); // received_at tiebreak
  expect(logicalCompare(a, c)).toBeGreaterThan(0);            // mixed: seq-bearing after? NO —
  // mixed seq/null falls back to ts compare:
  expect(logicalCompare({ seq: 9, ts: "2026-06-10T00:00:01Z", received_at: "" },
                        { seq: null, ts: "2026-06-10T00:00:05Z", received_at: "" })).toBeLessThan(0);
});

// test/writer.test.ts
import { test as t, expect as e } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { EnvelopeSchema } from "../src/types";
t("enqueue → flush batches in one txn; onFlush reports rowids + sessions", async () => {
  const db = tmpDb(); const seen: number[] = [];
  const w = new Writer(db, { maxBatch: 200, flushMs: 5, onFlush: (r) => seen.push(...r.rowids) });
  for (let i = 1; i <= 5; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  e(seen.length).toBe(5);
  e((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(5);
});
t("two-tier backpressure: accepts under limits, rejects over depth OR bytes (§5.2)", () => {
  const db = tmpDb();
  const w = new Writer(db, { maxQueue: 3, maxQueueBytes: 10_000_000 });
  for (let i = 1; i <= 3; i++) e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })))).toBe(true);
  e(w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 4, kind: "stop" })))).toBe(false);   // depth
  const w2 = new Writer(db, { maxQueue: 1000, maxQueueBytes: 10 });
  e(w2.enqueue(EnvelopeSchema.parse(mkEnv({ seq: 9, kind: "stop" })))).toBe(false);  // bytes
});
```

- [ ] **Step 2: Implement.**
  `order.ts`: `logicalCompare(a, b)` per §6.1 — both seqs non-null → `a.seq - b.seq`; else ts string compare (ISO sorts lexically); tie → received_at compare.
  `writer.ts`: class `Writer { enqueue(e): boolean; flushNow(): Promise<void>; depth(): number; bytes(): number }` — in-memory FIFO; `enqueue` returns false when `depth ≥ maxQueue` (default 10_000) OR `bytes ≥ maxQueueBytes` (default 256MB; size ≈ payload JSON length); a timer (`flushMs`, default 50) or `maxBatch` (default 200) triggers a flush: one `db.raw.transaction` looping `ingestWithElection`; collects `{rowids, sessionIds}` → `onFlush` callback (derive + SSE hook later). No backpressure HTTP semantics here — that's api.ts's mapping (503).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): logical order + serialized writer with two-tier backpressure (§5.2, §6.1)`

---

### Task 7: pipeline.ts — shared ingest pipeline (§2)

**Files:** Create `src/pipeline.ts`, `test/pipeline.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { makePipeline } from "../src/pipeline";

function rig(cfg: Partial<any> = {}) {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  const p = makePipeline(db, w, { redactContent: false, ...cfg } as any);
  return { db, w, p };
}
test("valid batch → accepted count; invalid envelope → per-item error, batch not poisoned", async () => {
  const { p, w, db } = rig();
  const res = p.ingest([mkEnv({ seq: 1 }), { junk: true }, mkEnv({ seq: 2 })] as any);
  expect(res.accepted).toBe(2); expect(res.rejected).toBe(1);
  await w.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(2);
});
test("scrub + caps run before storage", async () => {
  const { p, w, db } = rig();
  p.ingest([mkEnv({ seq: 1, payload: { api_key: "sk-x", prompt: "y".repeat(50_000) } })] as any);
  await w.flushNow();
  const row = db.raw.query("SELECT payload FROM events").get() as any;
  const pay = JSON.parse(row.payload);
  expect(pay.api_key).toBe("***");
  expect((pay.prompt as string).length).toBeLessThan(33_000);
});
test("redactContent=1 drops bodies, keeps names/counts (§11.3)", async () => {
  const { p, w, db } = rig({ redactContent: true });
  p.ingest([mkEnv({ seq: 1, name: "Bash", payload: { prompt: "secret words", tool_input: { x: 1 } } })] as any);
  await w.flushNow();
  const pay = JSON.parse((db.raw.query("SELECT payload FROM events").get() as any).payload);
  expect(pay.prompt).toBeUndefined();
  expect(pay.__redacted).toBe(true);
});
test("ts normalization: missing/invalid ts rejected; received_at set by db default", () => {
  const { p } = rig();
  expect(p.ingest([mkEnv({ ts: "not-a-date" })] as any).rejected).toBe(1);
});
test("backpressure surfaces as {backpressure:true}", () => {
  const { db } = rig();
  const w = new Writer(db, { maxQueue: 0 });
  const p2 = makePipeline(db, w, { redactContent: false } as any);
  expect(p2.ingest([mkEnv({ seq: 1 })] as any).backpressure).toBe(true);
});
```

- [ ] **Step 2: Implement `makePipeline(db, writer, cfg)`** → `{ ingest(raw: unknown[]): {accepted, rejected, backpressure, errors[]} }`. Per item: `EnvelopeSchema.safeParse` → reject on fail; validate `ts` parses to a finite date (reject otherwise, normalize to ISO); `redactContent` → replace payload with `{__redacted:true, name kept via envelope.name, counts: {keys: N}}`; else `scrub` then `capPayload`; `writer.enqueue` → false sets `backpressure:true` and stops consuming (remaining items dropped — emitters retry by design).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): shared ingest pipeline (§2)`

---

### Task 8: status.ts — total status machine (§6.1) ★ most-grilled contract

**Files:** Create `src/status.ts`, `test/status.test.ts`

The machine is a **pure function** over a `SessionView` — derive.ts (Task 9) builds the view from the DB.

- [ ] **Step 1: Failing tests — these ARE the §6.1 fixtures (every grill B1 hole):**

```ts
import { test, expect } from "bun:test";
import { deriveStatus, type SessionView } from "../src/status";

const T0 = Date.parse("2026-06-10T12:00:00.000Z");
const ev = (kind: string, msAgo: number, extra: any = {}) =>
  ({ kind, ts: new Date(T0 - msAgo).toISOString(), seq: null, received_at: "", call_id: null, status: null, ...extra });
const base: SessionView = { events: [], liveness: { pidFreshMs: null, heartbeatFreshMs: null }, endedSeen: false };
const at = (v: Partial<SessionView>) => deriveStatus({ ...base, ...v }, T0);

test("confirmed needs_you: unresolved permission_request", () => {
  const s = at({ events: [ev("permission_request", 30_000, { call_id: "c1" })] });
  expect(s.status).toBe("needs_you"); expect(s.inferred).toBe(false);
});
test("denied/decided permission clears (tool_end same call_id)", () => {
  const s = at({ events: [ev("permission_request", 30_000, { call_id: "c1" }), ev("tool_end", 10_000, { call_id: "c1" })] });
  expect(s.status).not.toBe("needs_you");
});
test("ANY later activity clears an abandoned permission (implicit clear, logical order)", () => {
  const s = at({ events: [ev("permission_request", 60_000, { call_id: "c1" }), ev("user_prompt", 5_000)] });
  expect(s.status).not.toBe("needs_you");
});
test("LATE TAIL BACKFILL cannot clear newer live attention (logical order, not arrival)", () => {
  // permission at T-10s (live); backfilled user_prompt with OLDER ts arrives later
  const s = at({ events: [ev("permission_request", 10_000, { call_id: "c9" }), ev("user_prompt", 120_000)] });
  expect(s.status).toBe("needs_you");
});
test("notification needs_you + successor clear", () => {
  expect(at({ events: [ev("notification", 20_000, { name: "permission_prompt" })] }).status).toBe("needs_you");
  expect(at({ events: [ev("notification", 20_000, { name: "permission_prompt" }), ev("assistant_message", 1_000)] }).status).not.toBe("needs_you");
});
test("inferred needs_you: tail-only assistant tool_use waiting ≥5s", () => {
  const s = at({ events: [ev("tool_start", 6_000, { call_id: "t1", ingest_path: "tail" })] });
  expect(s.status).toBe("needs_you"); expect(s.inferred).toBe(true);
});
test("error burst (≥3 tool_end errors in 60s) and sticky-until-success", () => {
  const errs = [ev("tool_end", 30_000, { status: "error" }), ev("tool_end", 20_000, { status: "error" }), ev("tool_end", 10_000, { status: "error" })];
  expect(at({ events: errs }).status).toBe("error");
  expect(at({ events: [...errs, ev("tool_end", 1_000, { status: "ok" })] }).status).toBe("working");
});
test("PI heartbeat does NOT pin working: heartbeats excluded from activity → idle", () => {
  const s = at({ events: [ev("assistant_message", 120_000), ev("heartbeat", 1_000)],
                 liveness: { pidFreshMs: null, heartbeatFreshMs: 1_000 } });
  expect(s.status).toBe("idle");
});
test("working: activity within 60s", () => {
  expect(at({ events: [ev("tool_end", 5_000, { status: "ok" })] }).status).toBe("working");
});
test("idle: alive but silent >60s; also stop/turn_end + >60s silence", () => {
  expect(at({ events: [ev("user_prompt", 90_000)], liveness: { pidFreshMs: 2_000, heartbeatFreshMs: null } }).status).toBe("idle");
  expect(at({ events: [ev("stop", 90_000)] }).status).toBe("idle");
});
test("done: session_end seen, or liveness gone + silence >5min", () => {
  expect(at({ events: [ev("session_end", 1_000)], endedSeen: true }).status).toBe("done");
  expect(at({ events: [ev("assistant_message", 6 * 60_000)] }).status).toBe("done");
});
test("UNKNOWN (the §6.1 totality fix): no liveness, 60s–5min silence, non-terminal last kind", () => {
  const s = at({ events: [ev("assistant_message", 120_000)] });
  expect(s.status).toBe("unknown");
});
test("stale liveness (pid file 30s old) treated as NO liveness → unknown not idle", () => {
  const s = at({ events: [ev("assistant_message", 120_000)], liveness: { pidFreshMs: 30_000, heartbeatFreshMs: null } });
  expect(s.status).toBe("unknown");
});
test("attention_since sticky + no unconditional expiry; stale flag at 30min", () => {
  const s = at({ events: [ev("permission_request", 45 * 60_000, { call_id: "c1" })] });
  expect(s.status).toBe("needs_you");           // STILL surfaced after 45min (no expiry)
  expect(s.staleAttention).toBe(true);          // but flagged for de-emphasis
});
test("priority: needs_you > error > working", () => {
  const s = at({ events: [ev("permission_request", 5_000, { call_id: "c1" }),
                          ev("tool_end", 30_000, { status: "error" }), ev("tool_end", 20_000, { status: "error" }), ev("tool_end", 10_000, { status: "error" })] });
  expect(s.status).toBe("needs_you");
});
```

- [ ] **Step 2: Implement `src/status.ts`.** Types + predicate order exactly per §6.1:

```ts
import { ACTIVITY_KINDS } from "./types";
import { logicalCompare } from "./order";

export interface ViewEvent { kind: string; ts: string; seq: number | null; received_at: string;
  call_id?: string | null; status?: string | null; name?: string; ingest_path?: string; }
export interface SessionView {
  events: ViewEvent[];                       // any order; derive sorts logically
  liveness: { pidFreshMs: number | null; heartbeatFreshMs: number | null };
  endedSeen: boolean;
}
export interface StatusResult { status: import("./types").SessionStatus; inferred: boolean;
  attentionSinceTs: string | null; staleAttention: boolean; }

const PID_FRESH = 10_000, HB_FRESH = 60_000, ACT_WIN = 60_000, DONE_SIL = 5 * 60_000,
      INFER_WAIT = 5_000, ERR_WIN = 60_000, ERR_N = 3, STALE_ATTN = 30 * 60_000;
const NOTIF_ATTN = new Set(["permission_prompt","idle_prompt","elicitation_dialog"]);

export function deriveStatus(v: SessionView, nowMs: number): StatusResult {
  const evs = [...v.events].sort(logicalCompare);
  const idx = (e: ViewEvent) => evs.indexOf(e);
  const ageMs = (e: ViewEvent) => nowMs - Date.parse(e.ts);
  const lastActivity = [...evs].reverse().find(e => ACTIVITY_KINDS.has(e.kind as any));
  const alive = (v.liveness.pidFreshMs != null && v.liveness.pidFreshMs < PID_FRESH)
             || (v.liveness.heartbeatFreshMs != null && v.liveness.heartbeatFreshMs < HB_FRESH);

  // --- needs_you (confirmed): unresolved permission_request / attention notification.
  // Resolution = same-call tool_end/permission_decision OR any LATER (logical order) user_prompt/assistant_message/tool_start.
  let attn: ViewEvent | null = null, inferred = false;
  for (const e of evs) {
    const isPerm = e.kind === "permission_request";
    const isNotif = e.kind === "notification" && NOTIF_ATTN.has(e.name ?? "");
    if (!isPerm && !isNotif) continue;
    const i = idx(e);
    const resolved = evs.some((s, j) => j > i && (
      (isPerm && (s.kind === "tool_end" || s.kind === "permission_decision") && s.call_id != null && s.call_id === e.call_id) ||
      ["user_prompt","assistant_message","tool_start"].includes(s.kind)));
    if (!resolved) attn = e;
  }
  // inferred (tail fallback): last activity is a tool_start with no tool_end for ≥5s
  if (!attn && lastActivity?.kind === "tool_start" && ageMs(lastActivity) >= INFER_WAIT) {
    const i = idx(lastActivity);
    const ended = evs.some((s, j) => j > i && s.kind === "tool_end" && s.call_id === lastActivity.call_id);
    if (!ended) { attn = lastActivity; inferred = true; }
  }
  if (attn) return { status: "needs_you", inferred,
    attentionSinceTs: attn.ts, staleAttention: ageMs(attn) > STALE_ATTN };

  // --- error: ≥3 tool_end(error) in 60s, sticky until a later success
  const errs = evs.filter(e => e.kind === "tool_end" && e.status === "error" && ageMs(e) <= ERR_WIN);
  if (errs.length >= ERR_N) {
    const lastErr = errs[errs.length - 1]!;
    const successAfter = evs.some((s, j) => j > idx(lastErr) && (s.kind !== "tool_end" || s.status !== "error") && ACTIVITY_KINDS.has(s.kind as any));
    if (!successAfter) return res("error");
  }
  // --- working / idle / done / unknown ladder
  const silence = lastActivity ? ageMs(lastActivity) : Infinity;
  if (lastActivity && silence <= ACT_WIN) return res("working");
  if (v.endedSeen) return res("done");
  if (alive && silence > ACT_WIN) return res("idle");
  if (lastActivity && ["stop","turn_end"].includes(lastActivity.kind) && silence > ACT_WIN) return res("idle");
  if (!alive && silence > DONE_SIL) return res("done");
  return res("unknown");                                   // §6.1 totality: the explicit default

  function res(status: StatusResult["status"]): StatusResult {
    return { status, inferred: false, attentionSinceTs: null, staleAttention: false };
  }
}
```

  (Note for the "late backfill" test: the backfilled `user_prompt` has an OLDER ts → sorts BEFORE the permission_request → `j > i` fails → cannot clear it. That's the whole point of logical ordering.)
- [ ] **Step 3: Run → PASS. Commit** `feat(core): total status machine (§6.1)`

---

### Task 9: derive.ts — view building, session upsert, rollups, context (§6.2, §6.3)

**Files:** Create `src/derive.ts`, `test/derive.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
import { test, expect } from "bun:test";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { Derive } from "../src/derive";
import { EnvelopeSchema } from "../src/types";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
function rig() {
  const db = tmpDb();
  const d = new Derive(db, () => NOW);
  const w = new Writer(db, { flushMs: 1, onFlush: (r) => d.onInsert(r.sessionIds) });
  return { db, d, w };
}
const eAt = (msAgo: number, over: any = {}) =>
  EnvelopeSchema.parse(mkEnv({ ts: new Date(NOW - msAgo).toISOString(), ...over }));

test("session row upserted with status, totals, last_event_at; session_version bumps on change only", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message",
    usage: { input: 100, output: 50, cache_read: 200, cache_write: 0, cost_usd: 0.05, cost_source: "computed" },
    model: "claude-fable-5", payload: { message: { id: "m1" } } }));
  await w.flushNow();
  let s = db.raw.query("SELECT * FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.status).toBe("working"); expect(s.tok_in).toBe(100); expect(s.cost_usd).toBe(0.05);
  expect(s.model_last).toBe("claude-fable-5"); expect(s.session_version).toBe(1);
  d.sweep();                                          // nothing changed → no bump
  s = db.raw.query("SELECT session_version v FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.v).toBe(1);
});
test("totals aggregate ONLY elected rows (quarantined usage excluded)", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", payload: {},   // unkeyed + usage → quarantined
    usage: { input: 999, output: 0, cache_read: 0, cache_write: 0, cost_usd: 9.99, cost_source: "computed" } }));
  await w.flushNow();
  const s = db.raw.query("SELECT tok_in, cost_usd FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.tok_in).toBe(0); expect(s.cost_usd ?? 0).toBe(0);
});
test("context gauge: latest assistant usage = input+cache_read+cache_write; window from model map (§6.2)", async () => {
  const { db, w } = rig();
  db.raw.run("INSERT INTO model_pricing(pattern, provider, match_kind, context_window) VALUES ('claude-fable-5','anthropic','exact',200000)");
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", model: "claude-fable-5", payload: { message: { id: "m1" } },
    usage: { input: 50_000, output: 1, cache_read: 100_000, cache_write: 10_000, cost_usd: null, cost_source: null } }));
  await w.flushNow();
  const s = db.raw.query("SELECT context_used, context_window, context_pct FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.context_used).toBe(160_000); expect(s.context_window).toBe(200_000); expect(s.context_pct).toBeCloseTo(0.8);
});
test("[1m] model suffix → 1,000,000 window; unknown model → 200,000 default", async () => {
  const { db, w } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "assistant_message", model: "claude-fable-5[1m]", payload: { message: { id: "m2" } },
    usage: { input: 1, output: 0, cache_read: 0, cache_write: 0, cost_usd: null, cost_source: null } }));
  await w.flushNow();
  const s = db.raw.query("SELECT context_window FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.context_window).toBe(1_000_000);
});
test("sweep flips working→idle/unknown as time passes (status recompute + version bump)", async () => {
  const { db, w, d } = rig();
  w.enqueue(eAt(5_000, { seq: 1, kind: "user_prompt" }));
  await w.flushNow();
  const v1 = (db.raw.query("SELECT session_version v FROM sessions").get() as any).v;
  const later = new Derive(db, () => NOW + 10 * 60_000);   // 10min later
  later.sweep();
  const s = db.raw.query("SELECT status, session_version v FROM sessions").get() as any;
  expect(s.status).toBe("done");                            // no liveness, >5min silence
  expect(s.v).toBe(v1 + 1);
});
```

- [ ] **Step 2: Implement `src/derive.ts`.** `class Derive { constructor(db, now: () => number); onInsert(sessionIds: string[]): SessionDelta[]; sweep(): SessionDelta[] }`.
  - `buildView(sessionId)`: query the last 200 events for the session (`SELECT kind, ts, seq, received_at, json_extract(payload,'$.call_id') call_id, json_extract(payload,'$.status') status, name, ingest_path FROM events WHERE session_id=? ORDER BY id DESC LIMIT 200`, reversed) + liveness from `sessions.pid`-side (this plan: liveness fields are NULL — Plan 2's tailer/registry fills them; the view passes `pidFreshMs:null, heartbeatFreshMs:null`; heartbeat events still feed `heartbeatFreshMs` via the newest `heartbeat` event's age) + `endedSeen` = any `session_end` event exists.
  - `recompute(sessionId)`: deriveStatus + totals via ONE SQL over elected rows (`SELECT SUM(tok_in)…, SUM(cost_usd)…, COUNT(CASE WHEN kind='tool_end'…) FROM events WHERE session_id=? AND elected=1`), context per §6.2 (latest elected assistant usage; window: exact model_pricing row → `[1m]` suffix → 1M → default 200k), then UPSERT sessions with COALESCE non-null policy (§5.1); **bump `session_version` only when (status, attention_since, totals, context) actually changed**; return delta or null.
  - `onInsert` recomputes the given sessions; `sweep()` recomputes all sessions with `status NOT IN ('done')` OR `ended_at IS NULL`. Returns deltas (api/sse uses them).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): derive engine — session upsert, elected-only rollups, context gauge (§6.2, §6.3)`

---

### Task 10: cost.ts — pricing lookup with variant guard (§7)

**Files:** Create `src/cost.ts`, `test/cost.test.ts`, `fixtures/pricing-seed.json`

- [ ] **Step 1: Failing tests:**

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { lookupPricing, computeCost, seedPricing } from "../src/cost";

function db() {
  const d = tmpDb();
  seedPricing(d, [
    { pattern: "claude-fable-5", provider: "anthropic", match_kind: "exact", in_per_mtok: 5, out_per_mtok: 25, cache_r_per_mtok: 0.5, cache_w_per_mtok: 6.25, context_window: 200_000 },
    { pattern: "claude-fable-5[1m]", provider: "anthropic", match_kind: "exact", in_per_mtok: 10, out_per_mtok: 37.5, cache_r_per_mtok: 1, cache_w_per_mtok: 12.5, context_window: 1_000_000 },
    { pattern: "claude-", provider: "anthropic", match_kind: "prefix", in_per_mtok: 3, out_per_mtok: 15, cache_r_per_mtok: 0.3, cache_w_per_mtok: 3.75, context_window: 200_000 },
    { pattern: "gpt-5", provider: "openai", match_kind: "prefix", in_per_mtok: 2, out_per_mtok: 8, cache_r_per_mtok: 0.2, cache_w_per_mtok: 2, context_window: 400_000 },
  ]);
  return d;
}
test("exact match wins over prefix", () => {
  expect(lookupPricing(db(), "anthropic", "claude-fable-5")!.in_per_mtok).toBe(5);
});
test("VARIANT GUARD: [1m] suffix never falls through to base/prefix row (§7)", () => {
  const d = db();
  expect(lookupPricing(d, "anthropic", "claude-fable-5[1m]")!.in_per_mtok).toBe(10); // its own exact row
  // a DIFFERENT [1m] model with no exact row must NOT silently price via 'claude-' prefix:
  expect(lookupPricing(d, "anthropic", "claude-opus-4-8[1m]")).toBeNull();
});
test("longest prefix wins within provider scope; cross-provider never matches", () => {
  const d = db();
  expect(lookupPricing(d, "anthropic", "claude-sonnet-4-6")!.in_per_mtok).toBe(3);
  expect(lookupPricing(d, "openai", "claude-sonnet-4-6")).toBeNull();
  expect(lookupPricing(d, null, "claude-sonnet-4-6")!.in_per_mtok).toBe(3);  // null provider = any
});
test("computeCost: 4-class math; unknown model → null + 'unpriced'", () => {
  const usage = { input: 1_000_000, output: 100_000, cache_read: 2_000_000, cache_write: 500_000 };
  const c = computeCost(db(), "anthropic", "claude-fable-5", usage)!;
  expect(c.cost_usd).toBeCloseTo(5 + 2.5 + 1 + 3.125);   // 5*1 + 25*0.1 + 0.5*2 + 6.25*0.5
  expect(c.cost_source).toBe("computed");
  expect(computeCost(db(), "anthropic", "mystery-model", usage)).toEqual({ cost_usd: null, cost_source: "unpriced" });
});
```

- [ ] **Step 2: Implement.** `seedPricing(db, rows)` (INSERT OR REPLACE). `lookupPricing(db, provider, modelId)`: (1) exact `(provider-or-any, pattern=modelId)`; (2) prefix candidates `match_kind='prefix' AND modelId LIKE pattern||'%' AND (provider IS NULL OR provider=?)`, longest pattern wins, **with the variant guard**: if modelId contains a variant marker (`/\[\dm\]$/` or `-thinking` or a trailing date suffix `/\d{8}$/`) the prefix row matches ONLY if the *pattern itself* includes that marker; (3) null. `computeCost` = per-mtok math or `{cost_usd:null, cost_source:"unpriced"}`. Also export `unpricedCount(db)` = `SELECT COUNT(DISTINCT model) FROM events WHERE cost_source='unpriced'`.
  `fixtures/pricing-seed.json`: 10–15 rows covering current Anthropic/OpenAI models incl. `[1m]` variants — vendor from the LiteLLM-derived snapshot named in §7; values must be plausible but the FIXTURE is the source of truth for tests (tests above use their own rows, so the seed file is data, not test-coupled).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): pricing lookup with variant guard + cost compute (§7)`

---

### Task 11: blocks.ts — 5h-block math, UTC (§7) ★ grilled contract

**Files:** Create `src/blocks.ts`, `test/blocks.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
import { test, expect } from "bun:test";
import { computeBlocks, currentBlock } from "../src/blocks";

// events = [{ts, cost_usd}] (already elected-filtered by the caller)
const E = (iso: string, c: number) => ({ ts: iso, cost_usd: c });

test("block opens floored to the UTC hour of first usage event; spans exactly 5h", () => {
  const blocks = computeBlocks([E("2026-06-10T12:34:56Z", 1)]);
  expect(blocks[0]!.start).toBe("2026-06-10T12:00:00.000Z");
  expect(blocks[0]!.end).toBe("2026-06-10T17:00:00.000Z");
  expect(blocks[0]!.spend).toBe(1);
});
test("event inside [start, end) joins; event at/after end opens a NEW floored block (gap rule)", () => {
  const blocks = computeBlocks([E("2026-06-10T12:00:00Z", 1), E("2026-06-10T16:59:59Z", 2), E("2026-06-10T17:00:00Z", 4)]);
  expect(blocks.length).toBe(2);
  expect(blocks[0]!.spend).toBe(3);
  expect(blocks[1]!.start).toBe("2026-06-10T17:00:00.000Z");
});
test("idle gap: next event after a dark stretch opens at ITS floored hour, not back-to-back", () => {
  const blocks = computeBlocks([E("2026-06-10T01:10:00Z", 1), E("2026-06-10T23:45:00Z", 1)]);
  expect(blocks[1]!.start).toBe("2026-06-10T23:00:00.000Z");
});
test("currentBlock: burn = spend/elapsed (clamped), projected = burn*5, resets_at = end; idle guard", () => {
  const now = Date.parse("2026-06-10T14:00:00Z");                 // 2h into a 12:00 block
  const cur = currentBlock([E("2026-06-10T12:30:00Z", 10)], now)!;
  expect(cur.resets_at).toBe("2026-06-10T17:00:00.000Z");
  expect(cur.burn_per_h).toBeCloseTo(5);                          // 10$/2h
  expect(cur.projected).toBeCloseTo(25);                          // *5h
  expect(currentBlock([], now)).toBeNull();                       // no usage → no block, burn 0 path
  const old = currentBlock([E("2026-06-09T01:00:00Z", 10)], now); // last block long over
  expect(old).toBeNull();
});
```

- [ ] **Step 2: Implement.** `computeBlocks(events)`: sort by ts; fold — if no open block or `ts >= open.end`, open `{start: floorUtcHour(ts), end: +5h}`; accumulate spend (and tokens if passed). `currentBlock(events, nowMs)`: last block where `now < end` else null; `elapsedH = clamp((now - start)/3600e3, 1/60, 5)` (ε = 1 minute floor — avoids div-by-~0 per §7); `burn = spend/elapsedH`; `projected = burn*5`. All math UTC; ISO outputs with `.000Z` via `new Date(ms).toISOString()`.
- [ ] **Step 3: Run → PASS. Commit** `feat(core): 5h block algorithm + burn/projection (§7)`

---

### Task 12: gaps.ts — blind-window markers (§6.4)

**Files:** Create `src/gaps.ts`, `test/gaps.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { recordGap, detectRestartGap, openGaps } from "../src/gaps";

test("recordGap persists + emits a synthesized gap event row", () => {
  const db = tmpDb();
  recordGap(db, { source: "cc", session_id: null, from_ts: "2026-06-10T01:00:00Z", to_ts: "2026-06-10T01:05:00Z",
                  reason: "collector_down", kinds_possibly_lost: ["permission_request","notification"] });
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps").get() as any).c).toBe(1);
  const ev = db.raw.query("SELECT kind, source FROM events WHERE kind='gap'").get() as any;
  expect(ev).toBeTruthy();
});
test("detectRestartGap: meta.last_alive_at older than threshold → gap on boot; fresh → none", () => {
  const db = tmpDb();
  const now = Date.parse("2026-06-10T12:00:00Z");
  db.setMeta("last_alive_at", new Date(now - 10 * 60_000).toISOString());   // 10min dark
  expect(detectRestartGap(db, now, 60_000)).toBe(true);
  expect((db.raw.query("SELECT reason FROM gaps").get() as any).reason).toBe("collector_down");
  const db2 = tmpDb();
  db2.setMeta("last_alive_at", new Date(now - 5_000).toISOString());
  expect(detectRestartGap(db2, now, 60_000)).toBe(false);
});
test("openGaps lists for Status/API", () => {
  const db = tmpDb();
  recordGap(db, { source: "pi", session_id: null, from_ts: "a", to_ts: "b", reason: "backpressure", kinds_possibly_lost: [] });
  expect(openGaps(db).length).toBe(1);
});
```

- [ ] **Step 2: Implement.** `recordGap(db, g)`: INSERT gaps + INSERT a synthesized `gap` event (source from g, session_id nullable→'' for the event row, payload = the gap record, elected=1 — it's the only representation and carries no usage). `detectRestartGap(db, nowMs, thresholdMs)`: read `meta.last_alive_at`; if present and older than threshold → recordGap(reason `collector_down`, kinds_possibly_lost = the §4.4 P-list `["permission_request","notification","stop","turn_start","turn_end"]`) → true. Server heartbeats `setMeta("last_alive_at", iso)` every 15s (wired in Task 15). `openGaps(db)` = SELECT all ordered desc limit 100.
- [ ] **Step 3: Run → PASS. Commit** `feat(core): durable gap markers + restart detection (§6.4)`

---

### Task 13: auth.ts — capability matrix + Host guard (§8.1) ★ grilled contract

**Files:** Create `src/auth.ts`, `test/auth.test.ts`

- [ ] **Step 1: Failing tests** (pure decision function — middleware wraps it in Task 15):

```ts
import { test, expect } from "bun:test";
import { authorize } from "../src/auth";

const off = { adminToken: null as string | null, ingestToken: null as string | null, demo: false };
const on  = { adminToken: "ADM", ingestToken: "ING", demo: false };
const req = (cls: any, over: any = {}) => ({ cls, host: "127.0.0.1:27487", header: null, query: null, ...over });

test("token OFF: read+ingest open, mutate REFUSED, health open (§8.1 v2 key change)", () => {
  expect(authorize(req("read"), off).ok).toBe(true);
  expect(authorize(req("ingest"), off).ok).toBe(true);
  expect(authorize(req("mutate"), off)).toEqual({ ok: false, status: 403, why: "mutation_disabled_no_token" });
  expect(authorize(req("health"), off).ok).toBe(true);
});
test("token ON: read needs admin token (header or SSE query); mutate needs admin; ingest accepts ingest-token", () => {
  expect(authorize(req("read"), on).ok).toBe(false);
  expect(authorize(req("read", { header: "ADM" }), on).ok).toBe(true);
  expect(authorize(req("read", { query: "ADM", sse: true }), on).ok).toBe(true);     // EventSource exception
  expect(authorize(req("read", { query: "ADM" }), on).ok).toBe(false);               // query only for SSE
  expect(authorize(req("mutate", { header: "ING" }), on).ok).toBe(false);            // ingest token ≠ admin
  expect(authorize(req("mutate", { header: "ADM" }), on).ok).toBe(true);
  expect(authorize(req("ingest", { header: "ING" }), on).ok).toBe(true);
  expect(authorize(req("ingest", { header: "ADM" }), on).ok).toBe(true);             // admin ⊇ ingest
});
test("single-secret mode: admin set, no ingest token → ingest requires admin", () => {
  const single = { adminToken: "ADM", ingestToken: null, demo: false };
  expect(authorize(req("ingest"), single).ok).toBe(false);
  expect(authorize(req("ingest", { header: "ADM" }), single).ok).toBe(true);
});
test("HOST GUARD: ingest+mutate reject non-loopback Host regardless of token (DNS rebinding, §8.1)", () => {
  expect(authorize(req("ingest", { host: "evil.example:27487" }), off)).toEqual({ ok: false, status: 403, why: "host_not_loopback" });
  expect(authorize(req("mutate", { host: "evil.example:27487", header: "ADM" }), on).ok).toBe(false);
  expect(authorize(req("read", { host: "evil.example:27487" }), off).ok).toBe(true);  // reads not host-gated
  expect(authorize(req("ingest", { host: "localhost:27487" }), off).ok).toBe(true);
});
test("generic ingest: refused unless demo=1 (§8.1)", () => {
  expect(authorize(req("generic"), off)).toEqual({ ok: false, status: 403, why: "demo_disabled" });
  expect(authorize(req("generic"), { ...off, demo: true }).ok).toBe(true);
});
```

- [ ] **Step 2: Implement** `authorize(r: {cls:"read"|"ingest"|"mutate"|"generic"|"health", host, header, query, sse?}, cfg)` → `{ok:true} | {ok:false, status:401|403, why}` exactly per the table in §8.1 (generic = ingest rules AND demo flag). Loopback hosts: `127.0.0.1`, `localhost`, `[::1]` with any port.
- [ ] **Step 3: Run → PASS. Commit** `feat(core): authority matrix + host guard (§8.1)`

---

### Task 14: sse.ts — stream manager (§8.2) ★ grilled contract

**Files:** Create `src/sse.ts`, `test/sse.test.ts`

- [ ] **Step 1: Failing tests** (test the manager's pure parts — frame formatting, client bookkeeping, replay/reset decisions — without real sockets):

```ts
import { test, expect } from "bun:test";
import { SseHub, frame } from "../src/sse";
import { tmpDb, mkEnv } from "./helpers";
import { Writer } from "../src/writer";
import { EnvelopeSchema } from "../src/types";

test("frame(): SSE wire format with event name + id + data", () => {
  expect(frame("argus.event", "42", { a: 1 })).toBe("event: argus.event\nid: 42\ndata: {\"a\":1}\n\n");
});
test("hello carries max_rowid, server_run_id; reset=true when cursor < oldest retained or run changed", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  for (let i = 1; i <= 3; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  const hub = new SseHub(db, "run-A");
  expect(hub.helloFor(null).reset).toBe(false);
  expect(hub.helloFor(null).max_rowid).toBe(3);
  expect(hub.helloFor("2").reset).toBe(false);                  // valid resume
  db.raw.run("DELETE FROM events WHERE id <= 2");               // prune
  expect(hub.helloFor("1").reset).toBe(true);                   // cursor below oldest retained
  expect(new SseHub(db, "run-B").helloFor("3", "run-A").reset).toBe(true);  // server restarted
});
test("replaySince pages events after a rowid", async () => {
  const db = tmpDb();
  const w = new Writer(db, { flushMs: 1 });
  for (let i = 1; i <= 5; i++) w.enqueue(EnvelopeSchema.parse(mkEnv({ seq: i, kind: "stop" })));
  await w.flushNow();
  const hub = new SseHub(db, "r");
  expect(hub.replaySince(2, 2).map(r => r.id)).toEqual([3, 4]); // limit respected
});
test("session frame id = s:<sid>:<version> (never a rowid)", () => {
  const hub = new SseHub(tmpDb(), "r");
  const f = hub.sessionFrame({ session_id: "abc", session_version: 7, status: "working" } as any);
  expect(f).toContain("event: argus.session\nid: s:abc:7\n");
});
test("slow client: buffered bytes over cap → kill flag", () => {
  const hub = new SseHub(tmpDb(), "r", { maxClientBuffer: 10 });
  const c = hub.addClient({ write: () => false /* always backpressured */, close: () => {} } as any, null);
  hub.pushToClient(c, "x".repeat(50));
  expect(c.dead).toBe(true);
});
```

- [ ] **Step 2: Implement.** `frame(event, id, data)`. `class SseHub { constructor(db, serverRunId, opts?); helloFor(lastEventId, claimedRunId?): {max_rowid, server_run_id, reset}; replaySince(rowid, limit=500): EventRow[]; sessionFrame(sessionRow): string; eventFrame(row): string; addClient(sink, cursor); broadcastEvent(rows); broadcastSessions(deltas); pushToClient(c, text); clients(): number }` — clients hold `{sink, dead, buffered}`; `pushToClient` accumulates `buffered` when `sink.write` returns false and sets `dead=true` + `sink.close()` past `maxClientBuffer` (default 1MB); 15s heartbeat comment `": hb\n\n"` via a timer the server starts. `reset` logic: `lastEventId != null && (lastEventId < oldestRetainedRowid || claimedRunId !== serverRunId)`. Oldest retained = `SELECT MIN(id) FROM events` (null-safe).
- [ ] **Step 3: Run → PASS. Commit** `feat(core): SSE hub — hello/reset, rowid replay, session_version frames, slow-client cap (§8.2)`

---

### Task 15: api.ts + server.ts — routes (§8) wired to everything

**Files:** Create `src/api.ts`, `src/server.ts`, `test/api.test.ts`

- [ ] **Step 1: Failing tests** (Hono's `app.request()` — no sockets needed):

```ts
import { test, expect } from "bun:test";
import { buildApp } from "../src/api";
import { tmpDb, mkEnv } from "./helpers";

function rig(cfgOver: any = {}) {
  const db = tmpDb();
  return { db, app: buildApp(db, { adminToken: null, ingestToken: null, demo: false, countUnkeyed: false,
    redactContent: false, serverRunId: "test-run", now: () => Date.parse("2026-06-10T12:00:00Z"), ...cfgOver }) };
}
const post = (app: any, path: string, body: any, headers: any = {}) =>
  app.request(path, { method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", host: "127.0.0.1:27487", ...headers } });

test("POST /api/ingest/cc accepts raw hook stdin (server wraps) and envelopes", async () => {
  const { app } = rig();
  // raw CC hook shape (no kind): server wraps via hook_event_name mapping (§4.3)
  const raw = { hook_event_name: "PreToolUse", session_id: "s1", cwd: "C:/p/demo", tool_name: "Bash",
                ts: "2026-06-10T11:59:59Z" };
  const r1 = await post(app, "/api/ingest/cc", raw);
  expect(r1.status).toBe(202);
  const r2 = await post(app, "/api/ingest/cc", mkEnv({ seq: 1 }));
  expect(r2.status).toBe(202);
});
test("POST /api/ingest/pi takes {events:[...]}; bad item → 207-style accepted/rejected counts", async () => {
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
```

- [ ] **Step 2: Implement `buildApp(db, opts)`.** Wire: config → `Writer` (opts.writerOpts passthrough) → `makePipeline` → `Derive` (+`onFlush` → derive.onInsert → `SseHub.broadcast*`) → routes. Middleware: classify route → `authorize()` → 401/403; never log query strings. Routes per §8 exactly:
  - `POST /api/ingest/cc`: body may be a canonical envelope OR raw hook stdin — if no `kind`, wrap: map `hook_event_name` per §4.3 table (PreToolUse→tool_start, PostToolUse→tool_end+status ok, PostToolUseFailure→tool_end+status error, PermissionRequest→permission_request, Notification→notification(name=notification_type), Stop→stop, SessionStart/End→session_*, SubagentStart/Stop→subagent_*, PreCompact→compaction, TaskCompleted→task_update, TeammateIdle→notification(name=teammate_idle), unknown→custom(name=hook_event_name)); hoist `session_id`, `cwd`, `source_app=leaf(cwd)`, `tool_name→name`, `tool_use_id→payload.call_id`; `ingest_path:"hook"`. → pipeline → 202 `{accepted, rejected}` or 503.
  - `POST /api/ingest/pi`: `IngestBatchSchema` → pipeline (`ingest_path:"ext"` default for pi). Same response.
  - `POST /api/ingest`: generic (auth class `generic`).
  - `GET /api/stream`: SSE via Hono streaming — send hello (reset per hub), replay `Last-Event-ID`/`?since` in pages, then live. Heartbeat every 15s. `X-Accel-Buffering: no`.
  - `GET /api/snapshot` `{sessions (active + recent 50, all columns incl. session_version, attention_inferred), counts by status, today: {cost_usd, tok_total, events}, max_rowid, gaps: openGaps()}`.
  - `GET /api/sessions` (filters: status/source/app/q/limit/before), `GET /api/sessions/:id` (header + totals + agents + tasks + gaps for session), `GET /api/sessions/:id/events` (kinds csv, limit≤1000 default 200, before_id pagination).
  - `GET /api/usage`: from/to/group=day|model|app|session — `WHERE elected=1 AND cost-bearing` aggregates + `{incomplete: {unpriced_models: N, unkeyed_usage_rows: meta, gaps_in_range: N}}`.
  - `GET /api/blocks`: feed `currentBlock` with elected usage events in the last 24h; plus today's closed blocks.
  - `GET/PUT /api/pricing(/:pattern)`: GET list; PUT upsert one row (mutate class), validates body (numbers ≥ 0, match_kind enum, provider required).
  - `GET /api/filters`: distinct apps/sessions(last 100)/kinds.
  - `GET /api/status`: counters from meta (`parser_malformed_lines` etc. — 0 in this plan), unkeyed rows, gaps, db size (`page_count*page_size` PRAGMAs), wal size (file stat null-safe), events/day (last 7d), tailer placeholder `{watched: 0, lagMs: null, paused: false}` (Plan 2 fills).
  - `POST /api/admin/prune?days=`: per §5.4 — delete old events + their msg_index rows (re-elect surviving member), keep sessions/gaps/meta; returns counts.
  - `GET /healthz`: `{ok, db: true, tailer: {...placeholder}, ingest: {lastCcAt, lastPiAt}, version}` (lastXxAt from meta, set by ingest routes).
  `src/server.ts`: `loadConfig(process.env)` → openDb → buildApp → `Bun.serve({port, fetch: app.fetch})`; 5s `derive.sweep()` timer → broadcast session deltas; 15s `setMeta("last_alive_at")`; boot: `detectRestartGap(db, now, 60_000)`; seed pricing from `fixtures/pricing-seed.json` when table empty; log one startup line.
- [ ] **Step 3: Run `bun test` (full suite) → ALL PASS.**
- [ ] **Step 4: Commit** `feat(core): full REST+SSE API with authority gating (§8)`

---

### Task 16: seed-demo + end-to-end smoke

**Files:** Create `scripts/seed-demo.ts`, `test/e2e.test.ts`

- [ ] **Step 1: `scripts/seed-demo.ts`** — posts to a running server (`ARGUS_URL` default `http://127.0.0.1:27487`): 3 sessions × ~80 events through `/api/ingest/cc` + `/api/ingest/pi` (NOT the generic route): (a) a CC session with a tool flow ending in an **unresolved permission_request** (needs_you card); (b) a CC session with a subagent pair (`subagent_start/stop`, agent_id set) + assistant_messages with usage + `payload.message.id` keys (elected money); (c) a PI session with reported costs + a heartbeat + then silence (idle). Plus one `recordGap`-shaped demo via a synthesized event. Print a summary table.
- [ ] **Step 2: `test/e2e.test.ts`** — boots the real server on an ephemeral port via `Bun.serve` (import buildApp directly), runs the seed module against it, then asserts: `/api/snapshot` shows 3 sessions with statuses `{needs_you, working|idle, idle|done}`; `/api/usage` total > 0; `/api/stream` (fetch with `Accept: text/event-stream`, read first chunks) delivers `argus.hello` then replayed `argus.event` frames; kill server.
- [ ] **Step 3: Run → PASS. Commit** `feat(core): demo seed + e2e smoke`

---

### Task 17: README + wrap

**Files:** Create `README.md`

- [ ] **Step 1:** README: what this is (1 para), quickstart (`bun install; bun test; bun run dev; bun run seed`), API table (copy §8 block), env table (§10.3), pointer to DESIGN.md + plans + the grill provenance. Note "capture plane, UI, Docker = Plans 2–4."
- [ ] **Step 2:** `bun test` full suite green. **Step 3: Commit** `docs(core): README` and tag `git tag core-v0.1`.

---

## Self-review (done during planning)

- **Spec coverage:** §2 pipeline (T7), §4.1/4.2 (T1), §4.3 hook mapping (T15), §5.1 (T3), §5.2 (T6), §5.3 (T5), §5.4 (T15 prune), §6.1 (T8), §6.2/6.3 (T9), §6.4 (T12), §7 (T10/T11), §8 (T13/T14/T15), §10.3 (T2), §11.3/11.5 (T4). **Not in this plan (later plans):** §3 capture sources + §4.2a identity fixtures + §4.4 parser exhaustiveness test (Plan 2 — needs parsers to exist), §9 UI (Plan 3), §10.1/10.2/10.4/10.5-bench + §11.2 egress smoke (Plan 4), §12.12/12.13 installers (Plan 2).
- **Type consistency:** `Envelope` (T1) is the only event currency; `ViewEvent` (T8) is a projection built in T9; `authorize` shape used by T15 matches T13; `SessionDelta` produced T9 → consumed T14/T15.
- **Placeholder scan:** route handlers in T15 are specified by exact request/response contracts + §8; all algorithmic cores (election, status, blocks, auth) have full code or exact rules; no TBDs.
