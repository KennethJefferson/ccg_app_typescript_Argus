# ARGUS — Design v2
## A web-based, Docker-hosted observability deck for local Claude Code + PI agents

Status: **VETTED** (v1 grilled by external judge 55/Codex; 13 confirmed defects folded in — see `CHANGELOG.md` and `__solutions/argus-design-grill/grill-report-narrative.md`). Date: 2026-06-10. Research provenance: `__research/00-SYNTHESIS.md` (+ 01–08).
Naming: Argus Panoptes, the hundred-eyed watchman. Tagline: "Every agent. Every move. Live."

> **v2 reading guide.** v1 was sound in architecture; the grill found 13 underspecified *contracts*. v2 makes them explicit. The biggest changes: a **single-user perimeter trust model stated outright** (§0, §8.1, §11.0), a **money-election spine** (§5.3, §7), **totality matrices** that fail CI rather than living in prose (§4.2a identity, §4.4 kind producers, §6.4 recoverability), and **disk-exhaustion + reconnect + atomic-install** mechanics (§8.2, §10.4, §12.13). Every change traces to a branch id `[B#]`.

---

## 0. Trust model (READ FIRST) `[B4, B13]`

ARGUS is a **single-user, single-host, loopback-perimeter-trust tool**. This is a deliberate stance, not an omission:

- The security boundary is **the loopback publish + the user-owned machine**. Everything that can reach `127.0.0.1:27487` is treated as the operator or as operator-authorized (agents, scripts, the browser). ARGUS does **not** attempt per-actor authorization between processes on the same host, because on a single-user box any local process already has the user's filesystem rights (it can read `~/.claude`, the DB, and `.env` directly). A per-process auth scheme would be theater.
- What ARGUS **does** enforce mechanically: (a) zero outbound network egress (§11.2); (b) zero LLM calls in v1 (§11.4); (c) ARGUS never mutates, steers, or blocks the observed agents (§1.2); (d) a **read/ingest/mutate capability split at the HTTP layer** (§8.1) so that a *misconfigured* or *remote-tunnelled* deployment degrades safely.
- What ARGUS does **not** claim: it is not a multi-tenant authorization system; it does not defend full-content confidentiality against a hostile local process; "agents can't see X" is never a security control, only a UI default.
- Anyone exposing ARGUS beyond loopback (SSH tunnel, tailscale) inherits the responsibility to set `ARGUS_TOKEN` and is then in the token-on enforcement model (§8.1). The default deck is loopback + token-off + **mutation-disabled** (new in v2 — see §8.1).

---

## 1. Goals and non-goals

### 1.1 Goals
- G1: One web deck showing every Claude Code (CC) and PI agent on this machine — live state, history, cost — grouped attention-first (Needs You → Working → Idle → Done).
- G2: **Zero-config baseline with honest scope** `[B9]`: with NO changes to any agent config, the deck shows history + liveness + *inferred* attention by reading agent data dirs through read-only mounts. **Precise attention (permission-wait) requires the hooks installer.** Push integrations (CC hooks, PI extension) are optional upgrades. Inferred attention is visually and structurally distinct from confirmed attention (§6.1, §9.2).
- G3: **Observability degrades safely, by stated mechanism** `[B9]`: emitters are fire-and-forget, always-exit-0, and byte-capped at ingest; the system makes zero LLM calls and zero external network calls in v1. "Can never harm the observed" is backed by the containment matrix in §3.5 — not asserted in the abstract. Residual vectors (PI module-load / async-rejection) are named there, not hidden.
- G4: **Numbers users can trust, against a pinned oracle** `[B3]`: cache-class-correct pricing, 5h-block math with parity to a **pinned ccusage version + pricing snapshot** (not "latest"), provenance label (reported/computed/unpriced) on every dollar figure, and visible incompleteness markers when a total includes unpriced or unelected rows.
- G5: Premium dark "mission control" aesthetic per the design tokens in §9 — restrained luxury, not neon clutter.
- G6: In-harness: every **read** the UI performs is a plain documented HTTP GET endpoint usable by agents/scripts (curl-able). Reads are the entire agent surface (§8.1).

### 1.2 Non-goals (v1)
- NOT an orchestrator: Argus never spawns, wraps, steers, or blocks agents (the omnara postmortem rule: observe, don't wrap).
- NOT multi-machine: single host. NOT a SaaS: no accounts, no cloud.
- NOT a per-actor authorization system: single-user perimeter trust (§0).
- NOT a transcript replacement: deep content lives in the source JSONL; Argus stores events + bounded excerpts.
- No HITL respond-back, no OTLP ingest, no alert push in v1 (Phase-2 list in §14).

---

## 2. System overview

```
┌─ host (Windows 11) ─────────────────────────────────────────────────────────┐
│  Claude Code ──hooks (14 events, async node shim; native http opt-in)─┐     │
│  PI (TUI/headless) ──global extension argus-pi.ts (batched POST)──────┤     │
│  ~\.claude\** , ~\.pi\agent\** (read-only bind mounts)                │     │
│                                                                       ▼     │
│  ┌─ Docker: service "argus" (Bun, one container) ────────────────────────┐  │
│  │  Ingest API (POST /api/ingest/*) ──┐                  127.0.0.1:27487   │
│  │  Tailer module (chokidar polling)  ├─► SHARED INGEST PIPELINE ──┐      │  │
│  │     (validate→normalize→scrub→cap→dedup/elect→enqueue)          ▼      │  │
│  │  SQLite WAL @ /data/argus.db (named volume argus-data)  single writer  │  │
│  │  Derive engine (status machine, cost, context, rollups)               │  │
│  │  SSE /api/stream (event cursor = rowid; session frames = session_version)│
│  │  Static UI (React SPA, built, served by same process)                 │  │
│  └────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

- One container, one process, one DB. Server: Bun + Hono + bun:sqlite. UI: React 19 + Vite + Tailwind v4 (built at image build; served static).
- Port: container 27487, published as `127.0.0.1:27487:27487` (loopback only). Server binds `0.0.0.0` inside the container (required for Docker publish); exposure is controlled at the publish layer.
- All host-side emitters target `http://127.0.0.1:27487` explicitly — never `localhost` (Node ≥17 resolves localhost to ::1 first; undici does not reliably fall back; documented prior incident class).
- **The capture paths share a failure domain** `[B9]`: three independent *sources* feed ONE collector process and ONE ingest pipeline. They are "mutually gap-filling at the source level" (§6.4), not "independent" — a collector crash blinds all three; a *source* outage is covered by the others where the data is file-resident.
- **Single ingest pipeline** `[B5]`: BOTH the HTTP ingest handlers and the tailer feed the same in-process pipeline — `validate (Zod) → normalize → scrub (§11.5) → byte-cap (§11.3) → dedup/elect (§5.3) → enqueue (§5.2)`. Nothing reaches the writer queue without passing every stage. The tailer does **not** enqueue directly.

---

## 3. Capture plane

Three independent capture **sources** feed one shared ingest pipeline (§2). Any subset may be active; each is sufficient for partial service. They cover each other's blind spots only for **file-resident** data (§6.4) — this is the precise meaning of "mutually gap-filling."

### 3.1 CC hooks (push, real-time)
- Events wired (the 14 verified present in the installed binary v2.1.170): `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `Notification`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `TaskCompleted`, `TeammateIdle`. Installer writes ONLY events the installed binary supports (known-event allowlist keyed by `claude --version`, conservative fallback = the 14). Newer doc-only events (PostCompact, StopFailure, PermissionDenied, …) are forward-compatible: the envelope passes unknown `hook_event_name` through as `kind: custom` with the name preserved (§4.3).
- Mechanism: per event, an entry in `~\.claude\settings.json` `hooks` arrays (composing with existing entries — orca's hooks already coexist this way): `{"type":"command","command":"node \"<abs path>\\argus-cc-shim.mjs\"","async":true,"timeout":5}`. **The command explicitly invokes `node`** `[B12]` (a bare `.mjs` path is not reliably launch-executable on Windows via the hook runner; the launcher is part of the contract). `timeout` is in **seconds** per the CC hooks schema (§13 reconciles the ladder).
- **Native http hooks are opt-in in v1** `[B12]`. If the installed CC supports `{"type":"http"}` hooks (probe at install by version), the installer offers `--http` to use `{"type":"http","url":"http://127.0.0.1:27487/api/ingest/cc"}` (zero spawn cost). It is NOT the default: version support proves the *schema* is accepted, not the *failure behavior* (does a down collector block or time out the tool call?). Default stays the command shim, whose failure semantics we own (always-exit-0). `--http` flips to default only once a behavioral collector-down test exists (§12.12).
- Shim contract (`integrations/cc/argus-cc-shim.mjs`, single file, no deps): read stdin fully → wrap as envelope → `fetch POST http://127.0.0.1:27487/api/ingest/cc` with `AbortSignal.timeout(1500)` → swallow ALL errors → `process.exit(0)` unconditionally. Budget: node start ~50–200ms, async:true means CC does not wait. The shim never logs, never writes files, never reads anything but stdin. **No byte caps in the shim** — it forwards raw; caps are applied authoritatively at ingest (§11.3), so the shim stays dumb and unbreakable.
- Identity: hook stdin carries `session_id`, `transcript_path`, `cwd`, `hook_event_name`, optional `agent_id`/`agent_type` (subagent context), plus event-specific fields (`tool_name`, `tool_input`, `tool_response`, `notification_type`, `trigger`, …). The shim forwards stdin verbatim as `payload` and hoists only `source_app` (= leaf dir name of `cwd`) and `ts`. **Canonical identity derivation is §4.2a**, not ad-hoc here.
- Installer: see §3.1-installer in §12.13 (consolidated installer contract).

### 3.2 PI extension (push, in-process, richest)
- File: `integrations/pi/argus-pi.ts`, installed by `install-pi-extension.bat` copying to `~\.pi\agent\extensions\argus-pi.ts` (global → covers every project). Modeled on disler's `pi-agent-observability` extension + the local `json-stream.ts` prototype.
- Subscriptions: `session_start`, `session_shutdown`, `before_agent_start` (boot snapshot digest: model, system-prompt sha256+bytes, skill/context-file names+sha256 — names and hashes only, never bodies), `agent_start`, `agent_end`, `turn_start`, `turn_end`, `message_end` (assistant only — NEVER `message_update`, the documented O(N²) firehose), `tool_call`, `tool_result`, `model_select`, `session_compact`. Per-turn metrics from `message_end.usage`: input/output/cacheRead/cacheWrite tokens + `cost.total` (PI computes cost itself) + latency-derived TPS. **The exact event→kind mapping is the §4.4 matrix** — "1:1 by name" was wrong and is removed `[B5]`.
- Delivery: in-memory queue, batch ≤50 events or 500ms, `fetch POST http://127.0.0.1:27487/api/ingest/pi` fire-and-forget with 2s abort; on failure keep ≤500 events ring-buffer (drop-oldest), retry next tick; `/healthz` probe with 3s abort at `session_start` only. **Ring-buffer flush on `session_shutdown`** is attempted (best-effort, 2s abort) so a clean shutdown bridges a short outage; an unclean kill loses the buffer — covered by the tailer for file-resident kinds (§6.4).
- Seq: the extension stamps a monotonic per-session `seq` (uint, starts 1) enabling idempotent ingest and gap detection.
- **Containment** `[B9, B5]`: every handler body is wrapped in try/catch. This contains *synchronous* handler throws. It does NOT contain (a) a module-load error (the extension fails to load at all → no events, surfaced as "PI source never connected" in Status, never as a TUI error), or (b) an async rejection escaping handler scope (mitigated: no `await` in handler bodies without a `.catch`; a top-level `process.on('unhandledRejection')` swallow-and-count guard is installed by the extension). These residuals are listed in §3.5. A characterization test (`verify.bat`) asserts a throwing handler never surfaces `extension_error` to the host.
- Delight (optional, default on): `ctx.ui.setStatus("argus", "◉ argus")` when connected; cleared when unreachable. No widgets, no other UI surface.

### 3.3 Tailer (pull, zero-config, backfill + depth)
- Runs inside the server process; feeds the shared ingest pipeline (§2), not the writer queue directly `[B5]`. Watch roots (env-configured, RO mounts): `/host/claude/projects/**\*.jsonl` (+ per-session `subagents/agent-*.jsonl`, `agent-*.meta.json`), `/host/claude/sessions/*.json` (live registry: pid, status, updatedAt), `/host/claude/tasks/<sessionId>/*.json` (todos), `/host/pi/sessions/**\*.jsonl`, and IF present `/host/pi/telemetry/instances/*.json` (pi-telemetry heartbeats; treated stale after 10s per its contract).
- chokidar with `usePolling: true, interval: 400, binaryInterval: 1200` — inotify does NOT propagate reliably across Docker Desktop bind mounts; polling is a correctness requirement, not a preference.
- **Watch-set lifecycle (bounded)** `[B11]`: admission = files with mtime within `ARGUS_TAIL_WINDOW_DAYS` (default 30). **Eviction** = a watched file whose mtime ages past the window is *unwatched* (removed from the active poll set) but its `tail_state` row is retained; **re-admission** on a fresh mtime touch. Active watched-file count is bounded by `ARGUS_MAX_WATCHED` (default 2,000) — excess admits newest-first and the overflow is surfaced in Status. This makes ongoing poll work bounded by the *active* set, not all-time history.
- **Reader-side line cap** `[B11]`: a single JSONL line larger than `ARGUS_MAX_LINE_BYTES` (default 8MB) is skipped + counted (`parser_oversize_lines`), never buffered whole — guards a pathological transcript line from blowing memory.
- Incremental read state: per-file `(path, size, mtime, first1k_sha256, byte_offset)` stored in `tail_state`; on change, read from stored byte offset; on identity mismatch (rotation/rewrite — CC rewrites `sessions/<pid>.json` wholesale; PI rewrites tasks), reread whole file. **On whole-file reread, all offset-derived `event_id`s for that file are invalidated and the rows re-elected** (§5.3) — offset ids are not stable across a rewrite. Malformed/partial trailing lines are skipped silently and counted (`parser_malformed_lines`), never fatal.
- Parsers: `parsers/cc.ts` (transcript line union: user/assistant/attachment/ai-title/mode/permission-mode/queue-operation/file-history-snapshot/…; typed after claude-code-log's Pydantic canon, translated to Zod) and `parsers/pi.ts` (v3 session format: session/model_change/thinking_level_change/message{user|assistant|toolResult|bashExecution|custom|branchSummary|compactionSummary}). Every parsed row carries the source file's `version` field and `data_version` (our parser schema rev). **Every parsed line type maps to a kind in §4.4 (no silent drops); unmapped-but-seen line types increment `parser_unmapped_lines` and surface in Status.**
- The tailer emits the SAME canonical envelopes as push paths, marked `ingest_path: "tail"`. Dedup/enrichment against push copies via §5.3 election rules.

### 3.4 Liveness
- CC: `~\.claude\sessions\<pid>.json` registry (poll 2s): presence + `updatedAt` freshness = alive. PI: argus-pi heartbeat event every 30s while a session is open; or pi-telemetry instance files if present. **Heartbeats feed liveness ONLY — they are never `ACTIVITY_KINDS` for status derivation** (§6.1) `[B1]`. Sessions with no liveness source degrade to event-recency heuristics (§6.1).

### 3.5 G3 containment matrix `[B9]`
"Observability can never harm the observed" decomposed into vectors + the mechanism that bounds each. A vector with no mechanism is a *named residual*, not a hidden risk.

| Vector | Mechanism | Residual? | Test |
|---|---|---|---|
| Hook shim slow/hangs | `async:true` (CC doesn't wait) + `AbortSignal.timeout(1500)` + always `exit(0)` | none | `verify.bat` shim-timeout |
| Hook shim error/crash | swallow all → `exit(0)`; never writes/logs | none | shim characterization |
| Native http hook blocks tool | **opt-in only** until behavioral test (§12.12) | yes (why it's opt-in) | §12.12 (deferred) |
| PI handler throws (sync) | per-handler try/catch | none | extension characterization |
| PI async rejection (escapes handler) | no bare `await` in handlers; top-level `unhandledRejection` swallow+count | **named residual** (relies on coding discipline) | lint rule + count metric |
| PI module fails to load | extension absent → no events; Status shows "PI never connected" | **named residual** (no events, but no harm) | install-detect test |
| Oversized payload | byte caps at ingest (§11.3), not in emitter | none | ingest cap test |
| Outbound egress from container | network-egress-blocked smoke asserts zero *attempted* connections (§11.2) | none | egress smoke |
| LLM token burn | zero LLM calls in v1 (§11.4) | none | grep/CI guard |

---

## 4. Canonical event envelope

### 4.1 Envelope (wire + storage, schema_version 1)
```jsonc
{
  "event_id": "uuid v4 (client-generated; server generates if absent). Tail: see §5.3",
  "schema_version": 1,
  "source": "cc" | "pi",
  "source_app": "display grouping key (leaf of cwd) — NOT an identity key (§4.2a)",
  "session_id": "canonical session id — derived per §4.2a",
  "agent_id": "subagent id | null (main thread)",
  "parent_agent_id": "for nested subagents | null",
  "seq": "uint, monotonic per (source, session_id) — push paths only; null from tailer",
  "ts": "ISO-8601 ms (emitter clock)",
  "kind": "see §4.2 + producer matrix §4.4",
  "name": "tool name / hook name / event subtype for display",
  "payload": { "raw, source-shaped JSON (byte-capped at ingest per §11.3)" },
  "model": "model id | null",
  "provider": "anthropic | openai | … | null (PI multi-provider)",
  "cwd": "absolute project path — canonical project identity (§4.2a)",
  "usage": { "input": 0, "output": 0, "cache_read": 0, "cache_write": 0,
             "cost_usd": null, "cost_source": "reported|computed|unpriced|null" },
  "ingest_path": "hook | ext | tail",
  "elected": "0|1 — set by §5.3; only elected=1 rows feed money/usage aggregates"
}
```

### 4.2 Kind enum (24)
`session_start session_end agent_start agent_end turn_start turn_end user_prompt assistant_message thinking tool_start tool_end permission_request permission_decision notification stop subagent_start subagent_stop task_update compaction model_change branch_nav error heartbeat custom`
Plus one **synthesized** kind added in v2: `gap` (§6.4) — emitted by the collector itself to mark blind windows. (25 total; `gap` has no external producer by design.)

### 4.2a Identity & attribution matrix (normative) `[B10]`
`source_app` is **display-only**; canonical project identity is the **normalized full `cwd`** (lowercased drive letter, forward slashes, trailing-slash stripped) — leaf-only grouping collides and splits on case/separator. Per artifact:

| Artifact | session_id | source_app (display) | cwd | agent_id / parent | title | git_branch |
|---|---|---|---|---|---|---|
| CC main transcript `projects/**/<uuid>.jsonl` | filename stem, **cross-checked vs line `sessionId`** (mismatch → `parser_identity_mismatch`++, line's field wins) | leaf(cwd) | line `cwd` | null / null | latest `ai-title` line | line `gitBranch` |
| CC subagent `subagents/agent-*.jsonl` | **parent session_id** (from sibling `agent-*.meta.json`), NOT the agent file stem | inherit parent | inherit | agent file id / parent session | — | — |
| CC `agent-*.meta.json` | parent session_id | — | — | declares agent_id + parent | — | — |
| CC registry `sessions/<pid>.json` | the file's session field (join key to transcripts) | leaf(cwd) | cwd | — | — | — |
| CC `tasks/<sessionId>/*.json` | directory name = session_id | inherit | — | — | — | — |
| PI session `sessions/**/<id>.jsonl` | header line `id` | leaf(header cwd) | header `cwd` | per-message agent fields / parent | `setSessionName` custom entry | — |
| PI telemetry `instances/*.json` | instance→session map field | — | — | — | — | — |
| CC hook stdin | payload `session_id` | leaf(payload cwd) | payload cwd | payload `agent_id`/`agent_type` | — | — |
| PI extension event | event `session_id` | leaf(cwd) | cwd | event agent fields | — | — |

- `session8` = first 8 chars of canonical `session_id` (display token only; never a key).
- **pid→session join** (liveness): registry `sessions/<pid>.json` carries both pid and session field; that field is the join to transcript-derived sessions. A registry entry with no matching transcript session is shown as "starting/headless" until events arrive.
- **Cross-path invariant** (tested): for a session seen on both push and tail, `push.session_id == tail-derived session_id`. Failures increment `parser_identity_mismatch` and surface in Status.
- The matrix is backed by **verbatim sample payloads** vendored under `evidence/identity-fixtures/` from the installed CC v2.1.170 + PI v0.78.1 — claims about line fields are fixtures, not assumptions.

### 4.3 Source mappings (normative) — see the exhaustive matrix in §4.4
- Pairing rule: tool_start/tool_end pair on `tool_use_id` (CC) / `toolCallId` (PI), normalized to `payload.call_id`; unpaired tool_start older than 10min is rendered as abandoned (status=unknown), never blocks anything.

### 4.4 Producer/consumer matrix — all kinds `[B1, B5, B6]`
Every kind's producer(s) across all four paths + synthesized signals. **A kind with no producer is a defect; `verify.bat` generates an exhaustiveness test asserting (a) every enum kind has ≥1 producer OR is explicitly marked synthesized/reserved, and (b) every parser line type maps to a kind.** `R` = recoverable from files (tail), `P` = push-only (lost in a collector-down window — see §6.4).

| kind | CC hook | CC tail | PI ext | PI tail | synth | recover |
|---|---|---|---|---|---|---|
| session_start | SessionStart | first transcript line | session_start | header | — | R |
| session_end | SessionEnd | — | session_shutdown | — | (liveness-gone, §6.1) | P* |
| agent_start | SubagentStart | meta.json appearance | before_agent_start/agent_start | message agent field | — | R |
| agent_end | SubagentStop | meta end | agent_end | — | — | R(cc)/P(pi) |
| turn_start | — | — | turn_start | — | — | P |
| turn_end | — | — | turn_end | — | — | P |
| user_prompt | UserPromptSubmit | user line | (n/a) | message{user} | — | R |
| assistant_message | — | assistant line (+usage) | message_end | message{assistant} | — | R |
| thinking | — | — | **(reserved — PI exposes no thinking-content event; producerless until verified)** | message{thinking?} | — | P |
| tool_start | PreToolUse | assistant tool_use block | tool_call | message tool block | — | R |
| tool_end | PostToolUse / PostToolUseFailure | user tool_result line | tool_result | message{toolResult} | — | R |
| permission_request | PermissionRequest | — | — | — | — | **P (hook-only)** |
| permission_decision | (PermissionDenied where emitted) | — | — | — | derived: tool_end w/ same call_id ⇒ allowed; later same-session user_prompt/assistant ⇒ implicit-clear | **P** |
| notification | Notification / TeammateIdle | — | — | — | — | **P (hook-only)** |
| stop | Stop | — | — | — | — | P |
| subagent_start/stop | SubagentStart/Stop | meta.json | (agent_start/end) | — | — | R |
| task_update | TaskCompleted | tasks/*.json | — | — | — | R |
| compaction | PreCompact | — | session_compact | compactionSummary | — | R(pi)/P(cc-pre) |
| model_change | — | mode/model line | model_select | model_change | — | R |
| branch_nav | — | — | — | branchSummary | — | R(pi) |
| error | PostToolUseFailure | tool_result error | tool_result error | message error | error-burst (§6.1) | R |
| heartbeat | — | — | (30s ext heartbeat) | — | — | (liveness only, never stored as activity) |
| custom | unknown hook_event_name | queue-operation/permission-mode/unknown line | unknown event | custom message | — | R |
| gap | — | — | — | — | **collector-emitted (§6.4)** | n/a |

\* `session_end` is push-only as an *explicit* event, but its *effect* (done) is reachable from liveness-gone + silence (§6.1), so a missed SessionEnd still resolves to `done`.

---

## 5. Storage (SQLite, WAL, synchronous=NORMAL)

### 5.1 Tables (DDL sketch; raw JSON + hoisted columns; `json_extract` for everything else)
```sql
events(  id INTEGER PRIMARY KEY,            -- rowid = global stream cursor (SSE event id)
         event_id TEXT UNIQUE NOT NULL, schema_version INT, source TEXT, source_app TEXT,
         session_id TEXT, agent_id TEXT, parent_agent_id TEXT, seq INT,
         ts TEXT, received_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
         kind TEXT, name TEXT, model TEXT, provider TEXT, cwd TEXT,
         tok_in INT, tok_out INT, tok_cache_r INT, tok_cache_w INT,
         cost_usd REAL, cost_source TEXT, ingest_path TEXT,
         elected INT NOT NULL DEFAULT 0,    -- §5.3: only elected=1 feeds money/usage
         payload TEXT NOT NULL, data_version INT);
  -- indexes: (session_id, id), (kind, id), (source_app, id), (ts),
  --          UNIQUE(source, session_id, seq) WHERE seq IS NOT NULL,
  --          (elected, model, ts)  -- money aggregates scan elected rows only
msg_index(                                  -- §5.3: the dedup/election spine [B2]
         nat_key TEXT PRIMARY KEY,          -- canonical natural key (see §5.3)
         source TEXT, session_id TEXT,
         push_event_id TEXT,                -- the push row for this logical moment (or null)
         tail_event_id TEXT,                -- the tail row (or null)
         elected_event_id TEXT,             -- which one counts for money/usage
         usage_present INT,                 -- 1 if any member carries usage
         file_path TEXT, file_line_uuid TEXT, file_byte_offset INT,  -- source-file identity
         updated_at TEXT);
sessions(session_id TEXT PRIMARY KEY, source TEXT, source_app TEXT, cwd TEXT,
         transcript_path TEXT, pid INT, started_at TEXT, last_event_at TEXT, ended_at TEXT,
         status TEXT,                       -- derived, §6.1
         status_changed_at TEXT, attention_since TEXT, attention_inferred INT,  -- [B9]
         session_version INT NOT NULL DEFAULT 0,  -- monotonic per-session ordering token [B7]
         model_last TEXT, context_used INT, context_window INT, context_pct REAL,
         title TEXT, git_branch TEXT,
         tok_in INT, tok_out INT, tok_cache_r INT, tok_cache_w INT, cost_usd REAL,
         tool_count INT, error_count INT, compaction_count INT,
         data_version INT, parser_malformed_lines INT, parser_identity_mismatch INT);
agents(  agent_id TEXT, session_id TEXT, type TEXT, name TEXT, parent_agent_id TEXT,
         status TEXT, current_tool TEXT, started_at TEXT, ended_at TEXT,
         tok_total INT, cost_usd REAL, PRIMARY KEY(agent_id, session_id));
tasks(   session_id TEXT, task_id TEXT, subject TEXT, status TEXT, updated_at TEXT,
         PRIMARY KEY(session_id, task_id));
model_pricing(pattern TEXT PRIMARY KEY, provider TEXT, match_kind TEXT,  -- exact|prefix [B3]
         in_per_mtok REAL, out_per_mtok REAL,
         cache_r_per_mtok REAL, cache_w_per_mtok REAL, context_window INT, updated_at TEXT);
tail_state(path TEXT PRIMARY KEY, byte_offset INT, size INT, mtime INT, head_sha TEXT, watched INT);
gaps(    id INTEGER PRIMARY KEY, source TEXT, session_id TEXT,  -- §6.4 [B6]
         from_ts TEXT, to_ts TEXT, reason TEXT, kinds_possibly_lost TEXT);
meta(key TEXT PRIMARY KEY, value TEXT);    -- schema_rev, install ids, counters, ccusage_pin
```
- Sessions upsert policy: COALESCE-based — never overwrite non-null with null (disler PI pattern); totals are recomputed incrementally on event insert inside the same transaction. **`session_version` increments on every status/total change** and is the ordering token for SSE session frames (§8.2).
- Migrations: additive only — `PRAGMA table_info` check → `ALTER TABLE ADD COLUMN`; `meta.schema_rev` records the level; no migration framework.
- Retention: none by default (history is the product); `ARGUS_RETENTION_DAYS` env + "Prune now" maintenance endpoint. **Prune scope is explicit** (§5.4) `[B11]`.

### 5.2 Write path
Single writer: ALL inserts go through one serialized writer queue in the server process (SQLite single-writer reality; WAL lets reads proceed). The shared ingest pipeline (§2) hands the writer fully-validated, scrubbed, capped, elected rows. Queue flushes in transactions of ≤200 events or 50ms. **Backpressure is two-tier** `[B5, B11]`:
- HTTP ingest: if queue depth >10k events OR queue bytes >256MB, return **503 `Retry-After: 1`** (emitters drop-and-continue by design).
- Tailer: never uses HTTP. It **pauses reading** when queue depth >10k OR bytes >256MB and resumes <5k — it can always catch up from files later. Pause/resume transitions are logged + surfaced in Status (`tailer.paused`).

### 5.3 Idempotency, dedup & election `[B2]`
The **election** primitive answers one question: *for a logical moment seen on multiple paths, which single row counts for money/usage?* Money correctness depends entirely on this.

- **Push idempotency:** `UNIQUE(source, session_id, seq)` → `INSERT OR IGNORE`; replays/retries are no-ops. `event_id` UNIQUE as second guard.
- **Tail event_id:** `sha1(source ∥ session_id ∥ file_line_uuid)` when the source line carries a uuid; `sha1(source ∥ session_id ∥ "off:" ∥ byte_offset)` ONLY for uuid-less line types. **Offset-derived ids are invalidated on whole-file reread** (§3.3) — the rows are deleted and re-elected, never left stale.
- **Natural key (`nat_key`) per source** (the election key): CC = transcript `message.id` (== the id a push hook would carry); PI = `responseId` else message `id`. A logical moment's `nat_key` is `sha1(source ∥ session_id ∥ message-natural-id)`.
- **Election rule (deterministic, arrival-order-independent):** maintained in `msg_index` via crash-safe UPSERT on every relevant insert:
  1. If a row carries `usage` and another member of the same `nat_key` does not, the **usage-bearing row is elected** (tail usually enriches push for CC, since CC hooks carry no tokens).
  2. If both/neither carry usage, the **push row is elected** when present, else the tail row.
  3. Election is recomputed whenever a new member arrives for an existing `nat_key` (push-after-tail and tail-after-push both converge to the same winner — order does not matter). On an election flip, the previously-elected row's `elected` is cleared and totals are **decremented**, the new winner's set and totals **incremented**, in one transaction.
- **No shared key (unkeyed usage):** if a usage-bearing row has no resolvable `nat_key`, it is **quarantined from money totals by default** `[B2-spawned]` — stored with `elected=0`, surfaced in Status as "uncounted usage (N rows)". Visible incompleteness beats silent wrong totals. (`ARGUS_COUNT_UNKEYED=1` opts into best-effort counting.)
- **Money/usage aggregates read ONLY `WHERE elected=1`.** `/api/usage`, `/api/blocks`, session rollups, and the cost engine all honor this — there is no `SUM(events.cost_usd)` anywhere.
- **Event *counts* may still double-list** a moment as two rows when kinds differ and no `nat_key` matches (UI groups by call_id/turn anyway). This is the declared accuracy boundary: **counts may over-list; money never double-counts** (K3).
- Overlap fixtures in `verify.bat`: push-first, tail-first, interleaved, dropped-push, PI key-drift, whole-file-reread — each asserts the elected total equals the ground-truth total.

### 5.4 Prune scope (explicit) `[B11]`
"Prune now" / `ARGUS_RETENTION_DAYS` deletes, for events older than N days: `events` rows, their `msg_index` entries (re-electing any surviving member), orphaned `agents`/`tasks`. It **keeps**: `sessions` rollup rows forever, `model_pricing`, `meta`, `gaps`. WAL is checkpointed post-prune; backups are pruned by the keep-7 rule (§12.7), independently. The Status page shows exactly what a prune at the current setting would remove before you run it.

---

## 6. Derived state

### 6.1 Session status machine (total, by construction) `[B1]`
States: `needs_you | working | idle | done | error`, plus the explicit default `unknown` so the machine is **total** — every session matches exactly one state at all times.
**Derivation model:** status is a **pure derived predicate over per-session logically-ordered history + liveness**, recomputed on every event insert + 5s sweep. "Logical order" = `(seq when present, else ts, tiebreak received_at)` — **never raw arrival rowid**, so late tail backfill cannot clear newer live attention. `attention_since` is persisted across recomputes (sticky) and only cleared by an explicit resolution predicate below.
**`ACTIVITY_KINDS`** (the only kinds that count as "activity"): all kinds EXCEPT `heartbeat`, `gap`, and `notification`. `LAST_ACTIVITY` = newest event whose kind ∈ ACTIVITY_KINDS.

Predicates, evaluated in priority order (first match wins): `needs_you > error > working > idle > done > unknown`.
- **needs_you** (`attention_since` set on entry; `attention_inferred` flag set per source):
  - *confirmed:* an unresolved `permission_request` (no matching `permission_decision`/`tool_end` for its `call_id` in logical order) OR a `notification` with type ∈ {permission_prompt, idle_prompt, elicitation_dialog} not yet resolved.
  - *inferred (tail-only fallback):* `LAST_ACTIVITY` is an assistant tool_use with no tool_result for ≥5s → `needs_you (inferred=true)`.
  - **Resolution (clears needs_you):** for permission — a `tool_end` with the same `call_id`, OR a derived `permission_decision` (§4.4), OR any later same-session `user_prompt`/`assistant_message`/`tool_start` in logical order (implicit clear). For notification — the same successor rule. **No unconditional time expiry** (a real long wait must stay surfaced); a 30-min `stale_attention` *flag* is added for sorting/visual de-emphasis only, never a state change.
- **error:** `tool_end(status=error)` burst (≥3 in 60s) OR terminal API-error event; sticky until any later successful event in logical order.
- **working:** an ACTIVITY_KIND event in the last 60s and not needs_you/error. (Heartbeats excluded ⇒ a quiet-but-alive PI session is not pinned working.)
- **idle:** alive (registry pid fresh <10s OR heartbeat fresh <60s) but no ACTIVITY_KIND event for >60s; ALSO any session whose `LAST_ACTIVITY` kind ∈ {stop, turn_end} with silence >60s.
- **done:** `session_end`/`agent_end` seen; OR liveness source gone AND silence >5min.
- **unknown** (explicit default): a session with no liveness source whose `LAST_ACTIVITY` is neither terminal nor recent and which matches none of the above (e.g. 60s–5min silence, no registry/heartbeat). Rendered as a muted "stale — last seen Xm ago" card; never silently mis-bucketed as working or done.
- **Stale-but-present liveness** is treated as **no liveness** for the done/unknown decision (a pid file that stopped updating >10s ago is not "alive").
- Fixtures (`verify.bat`): denied-permission, abandoned-permission, notification-clear, PI-heartbeat-idle, no-liveness-gap, stale-liveness-gap, session_end-recency, late-tail-backfill-does-not-reopen.

### 6.2 Context gauge
`context_used = input + cache_read + cache_write of the LATEST assistant usage in the session` (per claude-hud derivation); `context_window` from model map (model_pricing.context_window; `[1m]` model-id suffix → 1,000,000; default 200,000; PI: window from its model registry when the extension reports it, else map). Thresholds: amber ≥80%, red ≥90%. Compactions reset the curve and are annotated.

### 6.3 Rollups
Per-session totals maintained incrementally (elected rows only); daily/source_app/model aggregates computed by indexed queries over `WHERE elected=1` (no materialized views in v1; targets in §13 make this fine at local scale).

### 6.4 Recoverability & gap markers `[B6]`
"Gap-fill is automatic" is scoped precisely:
- **Recoverable (auto, within `ARGUS_TAIL_WINDOW_DAYS`):** every kind marked `R` in §4.4 — messages, tools, usage, most lifecycle, model changes, tasks. A collector-down window for these is closed by the tailer on next poll. **Beyond the window: manual backfill** (§12.8), surfaced as an explicit action.
- **Push-only (lost in a collector-down window):** every kind marked `P` — notably `permission_request` and `notification` (hook-only; no file representation), PI turn boundaries, CC PreCompact. These are **permanently lost** for the down window; attention degrades to the inferred heuristic until push resumes.
- **Gap markers (durable):** when the collector detects it was down or paused (process restart with a `received_at` gap; tailer pause/resume; ring-buffer overflow on the PI side reported via seq holes), it writes a `gaps` row (from_ts, to_ts, reason, `kinds_possibly_lost`) and emits a synthesized `gap` event. **Timelines render the gap as a hatched band; money totals are flagged "incomplete across N gaps"; Status lists gaps per source.** This lets a user distinguish "nothing happened" from "Argus was blind." Live `last-push-event-at` is health only — `gaps` is the persisted provenance.

---

## 7. Cost engine `[B3]`

- PI: trust `usage.cost.total` from the runtime (cost_source=reported). CC: compute from usage tokens × `model_pricing` (cost_source=computed). **Unpriced models → cost_usd=NULL, cost_source=`unpriced`** (never silently $0). All figures honor election (§5.3): only `elected=1` rows.
- **Pricing lookup (deterministic):** (1) exact `(provider, model-id)` match wins; (2) else **longest-prefix** match among `match_kind='prefix'` rows **scoped to the same provider**, with a variant guard — a `[1m]` / `-thinking` / dated suffix must match a pattern that explicitly covers it, never fall through to a base-model row (prevents silently pricing a 1M-context model at 200k rates); (3) else NULL/unpriced. User-entered patterns are validated (provider required, no empty prefix).
- Cache classes priced separately (cache_read ≈ 10x cheaper than input; cache_write at its own rate). Any UI total displays the 4-way split on hover.
- **5h-block math (full algorithm, in-doc):**
  - A block is a 5-hour window. **Timestamp basis = event `ts` in UTC** (display may localize; computation is UTC for determinism). The first usage event not inside an open block **opens a block floored to the start of its UTC hour**; the block spans exactly 5h `[floor, floor+5h)`. An event lands in the open block if `ts < block_end`, else it opens a new block (gap rule — idle gaps simply start a new block at the next event). `resets_at = block_end`.
  - **Burn** = `block_spend / max(elapsed_block_hours, ε)` where `elapsed_block_hours = (now − block_start)` clamped to (0, 5]; an idle/near-zero guard returns burn=0 rather than dividing by ~0. **Projected** = `burn × 5h` (the block's full-window extrapolation), shown with a "projected" tag.
  - `/api/blocks` includes **both** CC-computed and PI-reported elected spend (the block is cross-source).
- **Parity, pinned (G4):** `verify.bat` runs a vendored JSONL corpus through a **pinned ccusage version** (recorded in `meta.ccusage_pin`: version + flags + pricing-snapshot date + timezone) and asserts Argus agrees within $0.01. A future ccusage release that diverges is a **deliberate fixture refresh**, not silent drift. G4 promises parity with *that pinned version*, stated in the UI.
- Subscription reality: figures for subscription-billed usage are labeled "hypothetical API cost" in the UI (reddit accuracy-skepticism finding) — wording, not a different number.
- **Aggregate incompleteness:** any total (UI or API) that includes NULL/unpriced or sits across a `gap` carries an explicit "incomplete: N unpriced / M gaps" marker — a SQL aggregate never presents a partial total as complete.

---

## 8. API surface (all JSON; all GET endpoints are the in-harness agent API too)

```
POST /api/ingest/cc      hook/shim envelope-or-raw-hook-stdin (server wraps raw)
POST /api/ingest/pi      extension batch: { events: [envelope, …] }
POST /api/ingest         canonical envelope(s) — generic/demo path (gated, §8.1)
GET  /api/stream         SSE: named events (event: argus.event / argus.session / argus.hello),
                         argus.event id = events.rowid (replayable via Last-Event-ID/?since);
                         argus.session id = "s:<session_id>:<session_version>" (NOT a rowid);
                         argus.hello carries { max_rowid, server_run_id, reset:bool };
                         heartbeat comment every 15s; X-Accel-Buffering: no   [B7]
GET  /api/snapshot       fleet bootstrap: sessions (active + recent N) WITH session_version,
                         counts, today rollups, max rowid, open gaps
GET  /api/sessions?status=&source=&app=&q=&limit=&before=
GET  /api/sessions/:id   header + totals + agents tree + tasks + gaps
GET  /api/sessions/:id/events?kinds=&limit=&before_id=   (paged timeline)
GET  /api/usage?from=&to=&group=day|model|app|session    (elected rows only; incompleteness flagged)
GET  /api/blocks         current 5h block: spend, burn $/h, projected, resets_at (UTC basis)
GET  /api/pricing        + PUT /api/pricing/:pattern        (MUTATING — §8.1)
GET  /api/filters        distinct apps/sessions/kinds for filter chips
GET  /api/status         ingest health, gaps, counters (malformed/unmapped/identity-mismatch/unkeyed), DB+WAL+backup volume
GET  /healthz            { ok, db, tailer:{watched,lagMs,paused}, ingest:{lastCcAt,lastPiAt}, version }
POST /api/admin/prune    ?days=                            (MUTATING — §8.1)
```

### 8.1 Authority model (mechanical) `[B13]`
Per §0, ARGUS is single-user perimeter trust. The HTTP layer still enforces a **capability split** so a misconfigured/tunnelled deck degrades safely:

| Class | Endpoints | token OFF (default) | token ON |
|---|---|---|---|
| **read** | all GET except /healthz | open on loopback | require `X-Argus-Token` (SSE: `?token=` exception) |
| **ingest** | POST /api/ingest/cc, /pi | open on loopback | require **append-only** `X-Argus-Ingest-Token` (distinct from admin; see below) |
| **mutate** | PUT /api/pricing, POST /api/admin/prune | **REFUSED (403)** | require admin `X-Argus-Token` |
| **generic ingest** | POST /api/ingest | refused unless `ARGUS_DEMO=1` | `ARGUS_DEMO=1` + ingest token |
| health | /healthz | open | open |

- **Key change from v1:** mutating endpoints **refuse when no token is set** — "token off" now means *read + ingest open on loopback, mutation disabled*, not "everything open." To mutate you must set a token (opt into the authenticated model). `[B13-spawned]`
- **Two tokens, not one** `[B13-spawned]`: `ARGUS_TOKEN` (admin: read + mutate) and `ARGUS_INGEST_TOKEN` (append-only: ingest only, never reads or mutates). This lets the emitters carry a low-privilege secret without handing them prune/pricing authority. When `ARGUS_TOKEN` is set, the installers write `ARGUS_INGEST_TOKEN` into the shim/extension config. If only `ARGUS_TOKEN` is set (no ingest token), ingest falls back to requiring the admin token (single-secret mode) — documented as the weaker option.
- **Honest limits, stated:** with token off on a single-user box, any local process can read the API and the content store — this is the §0 trust model, not a defect. The token model exists for the tunnelled/shared case. ARGUS does not authenticate `source`/`session_id` on ingest (a local process could post synthetic events); on a single-user host this is out of scope, and Status shows per-source last-seen so anomalies are visible.
- **Browser token:** when token-on, the UI prompts once and holds the admin token in `sessionStorage` (not `localStorage`, not the URL); the SSE `?token=` exception is the one place it touches a query string, and the server **never logs query strings** (§11.5). Screenshot-leak risk is documented.
- CORS: same-origin only by default; `ARGUS_CORS_ORIGIN` to widen deliberately. **Host/Origin validation:** ingest + mutate reject requests whose `Host` is not `127.0.0.1`/`localhost`:27487 (DNS-rebinding guard), regardless of token state.

### 8.2 Live-update contract (complete) `[B7]`
- **Two frame families, two id schemes.** `argus.event` frames ARE events-table rows; `id = rowid`; replayable. `argus.session` frames are derived snapshots of session state; `id = "s:<session_id>:<session_version>"` — **not** a rowid, never used for stream resume.
- **Reconnect algorithm (normative):** native EventSource auto-reconnects with `Last-Event-ID`. On (re)connect the server sends `argus.hello { max_rowid, server_run_id, reset }`. The client **MUST** treat hello as the trigger to `GET /api/snapshot` and rebase session state before applying any further `argus.session` frames. `reset=true` when the client's `Last-Event-ID` is older than the oldest retained rowid (post-prune) OR `server_run_id` changed (server restarted) → client does a full resync. Because session frames carry `session_version`, a client applies a session frame only if its version **exceeds** the version it has from snapshot/prior frames — this resolves snapshot-vs-live merge ordering without a session event log.
- **`?since=<rowid>`** is honored for event replay only; a stale `?since` (below oldest retained) returns `reset` in hello, same path.
- **Slow-client policy:** per-client send buffer cap **1MB**; on exceed the server closes the connection with a `slow-consumer` reason; the client reconnects through the snapshot path. To avoid replay-burst livelock, on reconnect the server caps a single replay batch and lets the client paginate via `?since` — a client that can't keep up converges via snapshot rather than looping.
- Pruning never invalidates a *connected* client mid-stream (prune checkpoints between flushes); it only affects resume cursors, handled by `reset`.

---

## 9. UI

### 9.1 Information architecture
Left icon rail (Fleet / Live Tail / Usage / Status / Settings) → center content → right detail drawer (Session detail opens as route, not modal). Keyboard-first: `cmdk` palette (`/` focus search, `g f` fleet, `g l` live, `?` keymap overlay).

### 9.2 Views
- FLEET (landing): top 4-up stat header (Active now / Needs you / Cost today / Tokens today) with shimmer-on-hover; below, sessions as cards grouped NEEDS YOU → WORKING → IDLE → recent DONE (collapsible "… N more"), with `unknown`/stale sessions in a muted "Stale" group (never silently in Working/Done) `[B1]`. **Confirmed vs inferred needs_you are counted and sorted separately** `[B9]`: the "Needs you" stat shows `confirmed (+N inferred)`; confirmed cards sort above inferred; inferred cards carry a hollow amber dot + "inferred" tick + the reason; a session is never counted in the confirmed total on a heuristic. Card anatomy: 4px status strip (left, pulses while working) · LiveDot · source badge (CC=ember, PI=violet) · source_app + session8 in mono · model chip · current tool line · context fuel gauge (amber/red) · cost-this-session (with provenance dot: computed/reported/unpriced) · time-in-state · "copy resume command" on hover. Gap bands appear inline on a card's mini-timeline.
- LIVE TAIL: LivePulseChart strip (canvas, 60 buckets, ranges 1m/3m/5m/10m) above a virtualized event stream (tanstack-virtual). Row anatomy: dual identity stripes (app-color + session-color, deterministic hash palettes) · kind + tool emoji combos · name/summary line (per-kind extractors) · model badge · token/cost chips · expandable raw payload with copy. Filter chips: source/app/session/kind + free text; stick-to-bottom with override; toast on first event from a new source_app. **Gap markers render as hatched rows** with from/to + reason.
- SESSION DETAIL: header (status incl. inferred flag, app, cwd, branch, model history, context gauge, totals incl. 4-way token split + cost w/ provenance) + tabs: Transcript · Timeline (tool spans; permission-wait as its own amber lane; **gap bands hatched**) · Tree (agent-prism TreeView via agent_id/parent_agent_id) · Context (pct over time, compaction markers).
- USAGE: opcode 4-up + date-range chips + tabs Overview/By model/By app/By session/Timeline; 5h-block card (UTC-based spend, $/h burn, projected, resets-at countdown); **incompleteness banner** when the range includes unpriced rows or gaps.
- STATUS: ingest health per path (last CC hook, last PI batch, tailer lag + paused state, watched-file count + overflow), **gaps list per source**, all counters (malformed / unmapped / identity-mismatch / oversize / unkeyed-usage), DB + WAL + backup volume + projected growth, schema_rev, pricing staleness + `ccusage_pin`, install state of integrations, prune-preview.

### 9.3 Design language (tokens)
- Surfaces: OKLCH charcoal ladder, hue 265: bg `oklch(0.145 0.006 265)` → surface `0.175` → elevated `0.205` → hover `0.225`; borders `0.275` / `0.355`. Never pure black; depth via ladder + shadow.
- Brand: ONE duotone gradient, ember→violet (`#D97757` → `#8B5CF6`, 135deg) — CC's clay and PI's violet fused. Used ONLY for: wordmark (gradient-clipped "ARGUS" + eye glyph), primary CTA, focus rings, one glow shadow. Everything else monochrome; secondary buttons white-on-dark (opcode inversion).
- Status colors (never brand): working blue `oklch(0.72 0.155 245)` · done teal `oklch(0.755 0.165 168)` · needs_you amber `oklch(0.80 0.16 75)` · error red `oklch(0.637 0.237 25)`; each with a 14%-alpha `-soft` tint. Inferred needs_you uses the amber at reduced chroma + hollow fill.
- Type: Geist (UI; ss01, cv11) + Geist Mono (ALL machine data). Bundled locally (OFL); zero external font fetches. 13–14px base, dense.
- Liveness theater: LiveDot ping · 4px StatusStrip pulse · blinking cursor after live tool name · ◐◓◑◒ steps(4) spinner · shimmer on stat cards · scanline texture ONLY on empty states. Motion 150–300ms ease-out; `prefers-reduced-motion` honored.
- Theme system: CSS custom properties (~24 vars) — dark only in v1.

---

## 10. Docker & ops

### 10.1 Compose topology (`docker-compose.yml`)
- Service `argus`: image built from `Dockerfile` (multi-stage: bun build UI → bun runtime, non-root user); `ports: ["127.0.0.1:27487:27487"]`; `restart: unless-stopped`; healthcheck `CMD wget -qO- http://127.0.0.1:27487/healthz || exit 1` (interval 30s, start_period 10s); volumes: `argus-data:/data`, `${ARGUS_CLAUDE_DIR}:/host/claude:ro`, `${ARGUS_PI_DIR}:/host/pi:ro`. `.env` ships with this machine's values (`C:/Users/Tony Baloney/.claude`, `C:/Users/Tony Baloney/.pi/agent`) — forward slashes, quoted.
- `docker-compose.dev.yml`: bind-mounts source, runs `bun --watch` server + Vite dev server (5173 proxied), for development only.

### 10.2 Batch files (house convention: @echo off, setlocal, pushd "%~dp0", numbered steps, errorlevel gates, escaped parens, choice for destructive)
- `start.bat` — [1/4] docker up check → [2/4] build → [3/4] up -d → [4/4] poll /healthz (≤30s) then open browser + ps. Idempotent.
- `stop.bat` — `docker compose down` (volumes kept). `logs.bat` — logs -f --tail 200. `dev.bat` — dev stack foreground. `status.bat` — ps + curl /healthz. `clean.bat` — `down --rmi local` (no confirm; image only, volume kept). `teardown.bat` — `choice /C YN` → `down -v --rmi all` (DESTROYS history; says so). `seed-demo.bat` — POSTs a scripted demo fleet (needs_you card, subagent tree, cost data, **a gap band**) to /api/ingest (`ARGUS_DEMO=1`).
- `install-cc-hooks.bat` / `uninstall-cc-hooks.bat`, `install-pi-extension.bat` / `uninstall-pi-extension.bat` — §12.13 installer contract. USER actions; nothing in start.bat touches agent configs.
- `verify.bat` — see §10.5 (split smoke vs bench).

### 10.3 Runtime config (env)
`ARGUS_PORT` (27487) · `ARGUS_TOKEN` (off; admin) · `ARGUS_INGEST_TOKEN` (off; append-only) · `ARGUS_CLAUDE_DIR` / `ARGUS_PI_DIR` (mounts) · `ARGUS_TAIL_WINDOW_DAYS` (30) · `ARGUS_MAX_WATCHED` (2000) · `ARGUS_MAX_LINE_BYTES` (8MB) · `ARGUS_RETENTION_DAYS` (off) · `ARGUS_REDACT_CONTENT` (0) · `ARGUS_COUNT_UNKEYED` (0) · `ARGUS_DEMO` (0) · `ARGUS_CORS_ORIGIN` (same-origin).

### 10.4 Disk-exhaustion failure mode `[B11]`
History-as-the-product means disk is a deliberately-unbounded axis — so it needs explicit terminal behavior:
- **Surfacing:** Status shows DB size + WAL size + backup-dir size + events/day + projected days-to-a-configurable-soft-limit. A soft limit (`ARGUS_DISK_SOFT_LIMIT`, default off) raises a UI banner when crossed.
- **On `SQLITE_FULL` / write failure:** the writer enters **degraded read-only mode** — ingest returns 507, the tailer pauses, the UI shows a persistent "storage full — ingest paused" banner with the prune-preview and backup-location. No crash, no corruption (WAL + the write was atomic). Reads keep working.
- **Backup failure** (daily `VACUUM INTO`, §12.7): if the backup can't be written (e.g. would itself fill disk — `VACUUM INTO` needs ~DB-size free space), it's **skipped + logged + surfaced**, never partial; the keep-7 rotation still prunes old backups first to make room.

### 10.5 `verify.bat` test inventory (authoritative) `[B8]`
Two tiers, each test labeled with an enforcement class — `[test]` (asserted), `[bench]` (measured, threshold-gated on bench hardware only), `[config]` (pinned constant), `[observed]` (recorded, non-gating):
- **smoke** (fast, every run): exhaustiveness (§4.4 kind/parser matrices) `[test]`; status-machine fixtures (§6.1) `[test]`; election overlap fixtures (§5.3) `[test]`; identity cross-path invariant (§4.2a) `[test]`; ccusage parity on the vendored corpus against `ccusage_pin` `[test]`; install-roundtrip on a fixture settings.json (§12.13) `[test]`; egress smoke (§11.2) `[test]`; ephemeral compose up + seed + assert /api/snapshot + /api/status shape `[test]`.
- **bench** (opt-in, `verify.bat --bench`): ingest ≥2,000 ev/s on the pinned fixture `[bench]`; SSE broadcast ≤50ms post-commit `[bench]`; 1M-row Fleet/Usage query <100ms on the synthetic 1M fixture `[bench]`; Playwright Fleet first-paint ≤1s `[bench]`; shim p95 wall-time ≤500ms over N=200 `[bench]`.
Every §13 number names its class + fixture here; nothing is "implied but untested."

---

## 11. Security & privacy

- 11.0 **Threat model** `[B4]`: the boundary is the loopback publish + the user-owned single-user machine (§0). In scope: accidental external exposure (mitigated — loopback default, Host/Origin guard, token-on path for tunnels), egress exfiltration (mitigated — §11.2), token leakage via logs/URL (mitigated — §8.1, §11.5). **Out of scope** (stated, not silently ignored): a hostile *local* process or local agent reading the API or the DB directly (it already has the user's filesystem rights); full-content confidentiality between local processes. Same-origin CORS is *not* claimed sufficient against browser-origin attacks — the Host guard + token-on path is the actual control.
- 11.1 Exposure: published on loopback only by default; no account system; optional admin + ingest tokens (§8.1). Remote access pattern documented as SSH tunnel / tailscale + token-on — never a 0.0.0.0 default.
- 11.2 **Zero egress (asserted, not assumed)** `[B4]`: the image makes NO outbound network calls at runtime (pricing vendored, fonts bundled, no telemetry/update checks). `verify.bat` runs the container with egress blocked except the published port AND asserts **zero attempted outbound connections** (a connection *attempt* fails the test, not just a feature regression) via a sidecar that counts blocked SYNs.
- 11.3 Content policy: full local capture ON by default (single-dev, loopback): prompts, tool args/results stored with byte caps applied **at ingest** — text ≤32,000 bytes, args ≤16,000, results ≤32,000, batch ≤4MB (disler truncateToBytes, `…[truncated N bytes]` suffix). **Oversized handling is truncate-not-reject** for content fields; a batch exceeding 4MB is rejected with 413 + counted (the emitter drop-and-continues). `ARGUS_REDACT_CONTENT=1` → metadata-only ingest (drops bodies, keeps names/counts/hashes). PI boot snapshots store names+sha256 only, regardless of flag.
- 11.4 **No token burn (v1, period)** `[B9]`: Argus makes **zero LLM calls in v1** — full stop. AI summaries are Phase-2, opt-in, **disabled by default**, cached, and clearly costed; enabling them is the one feature that would make an outbound call, and it is gated + labeled when it ships. The v1 zero-egress claim (§11.2) and this are the same guarantee stated for two surfaces.
- 11.5 Secrets hygiene: ingest scrubber (runs in the shared pipeline, below BOTH http and tail) masks values of keys matching `/token|secret|password|api[-_]?key|authorization/i` in payloads at write time (`***`), counted in meta. **Server never logs request query strings** (protects the SSE `?token=`). Best-effort on free-form prose, documented as such.

---

## 12. Failure modes & recovery (each with mechanism, not hope)

- 12.1 Collector down: shim/extension swallow errors instantly (≤2s aborts), agents unaffected. **Recovery is scoped** (§6.4): file-resident kinds gap-fill via the tailer (auto within window, manual beyond); hook-only kinds (permission/notification) are lost for the window and a `gap` marker is written. Not "all automatic."
- 12.2 Torn/partial JSONL tails: skip + count (`parser_malformed_lines`), re-attempt next poll from same offset.
- 12.3 Schema drift (CC/PI update): unknown line types → `custom` kind + `parser_unmapped_lines` counter (visible, not lost); per-row `version`+`data_version`; Status surfaces "unknown event types seen" as the upgrade signal. Parsers versioned, additive.
- 12.4 Event storms: ingest backpressure 503 + byte cap (§5.2); UI caps live buffer at 1,000 rows; pulse chart O(60).
- 12.5 Duplicate delivery: election identities (§5.3) make ingest at-least-once-safe; money computed only from elected rows; counts may over-list (K3).
- 12.6 Clock skew: stream order = server rowid (arrival); display order = `ts`; status derivation uses per-session **logical order** (§6.1); `last_event_at` = max(received_at). Skewed emitter clocks cannot wedge status.
- 12.7 DB corruption/loss: WAL + daily `VACUUM INTO /data/backup/argus-<date>.db` (keep 7, rotate-before-write); backup-failure handled (§10.4); teardown.bat is the only intentional destroyer and says so.
- 12.8 Tailer cold start on huge history: initial scan window-limited (30d); backfill beyond window is an explicit maintenance action with progress reporting.
- 12.9 Windows path/quoting class: installer-written hook commands are fully quoted **and node-launched** (§12.13); compose mounts quoted forward-slash; shim takes no argv (stdin only).
- 12.10 IPv6/localhost class: all emitters hardcode 127.0.0.1; server binds 0.0.0.0 in-container; documented in every integration header.
- 12.11 **Disk exhaustion** (§10.4): degraded read-only mode on SQLITE_FULL, never crash/corrupt.
- 12.12 **Native http-hook failure semantics** `[B12]`: until a behavioral test proves a CC native http hook is non-blocking + bounded when the collector is down, native http mode is **opt-in** (`--http`), and the command shim (failure semantics we own) is the default. The test (compose-down, fire each hook event type, assert the tool call is not blocked/delayed beyond `timeout`) is the gate to make it default.
- 12.13 **Installer contract (safe + reversible)** `[B12]`:
  - **Atomic write with CAS:** read settings.json → compute merge → write a temp file **in the same directory** → fsync → **re-read the on-disk bytes and compare against the bytes the displayed diff was computed from** (compare-and-swap); if they differ (a running CC or another tool rewrote it in the confirm window), **abort** with a clear message and re-run — never blind-overwrite. On match, atomic `rename` over the original (bounded Windows retry on transient sharing-violation, then fail clean).
  - **Running-CC caution:** if `~\.claude\sessions\*.json` shows a fresh `updatedAt` (CC running), warn and require `--force`; this is advisory (the CAS recheck is the real guard — the liveness check just reduces surprise).
  - **Markers parsed, not grepped:** argus entries are identified by a structured marker field + **port-agnostic** `/api/ingest/cc` URL match (parse the JSON hook array, match objects — not string search), so a custom port still uninstalls cleanly. Covers both command and http entries + mode switches.
  - **Uninstall reverses by marker** (removes argus entries), **never restores the backup** (that would clobber post-install user/tool edits). Backups are for disaster recovery only.
  - **PI installer:** atomic copy/delete of `argus-pi.ts`; overwrite asks confirm; **uninstall says "removed; takes effect on the next PI session"** — file deletion does not unload already-loaded extension code in a running session (lifecycle-bounded, stated).
  - **Fixture tests** (`verify.bat` smoke): coexistence with existing hooks, idempotent re-install, uninstall restoration, custom port, malformed-JSON abort, concurrent-mutation CAS abort, kill-mid-write recovery, explicit-node-command launch, shim↔http transition, PI install/uninstall roundtrip.

---

## 13. Performance budgets (local scale; enforcement class per §10.5)

Each number names its class + fixture in §10.5 — no implied-but-untested budgets `[B8]`. The hook timing ladder is consistent and units are explicit: **hook `timeout`=5s** (CC schema, seconds) **> shim fetch abort 1500ms > shim p95 health target 500ms** (the abort is the tail cap, the p95 is a health target, the 5s is CC's own ceiling).
- Hook shim wall time ≤500ms p95 — `[bench]`, N=200, shim fixture. (async, CC never waits.)
- Extension overhead ≤1ms amortized per event; batch flush ≤500ms cadence — `[observed]`.
- Ingest sustained ≥2,000 events/s — `[bench]`, fixture replay.
- SSE fan-out: ≤16 concurrent clients (`[config]`); broadcast latency ≤50ms post-commit — `[bench]`.
- UI: 60fps scroll on 10k rows via virtualization (`[observed]` design target); Fleet first paint ≤1s — `[bench]`, Playwright.
- Tailer poll cycle ≤400ms nominal (`[config]`); lag at /healthz (`tailer.lagMs`) (`[observed]`).
- DB: events at 1M rows keeps Fleet/Usage queries <100ms — `[bench]`, synthetic 1M fixture (elected-row indexes).

---

## 14. Phasing

- V1 (this design, build now): capture plane (3 sources, shared pipeline) + envelope/store + **election spine** + total status machine + cost engine (pinned parity) + SSE (complete reconnect contract) + Fleet/Live Tail/Session(Transcript+Timeline+Tree+Context)/Usage/Status + gap markers + Docker + batch set + seed-demo + verify suite (smoke+bench) + safe installers.
- Phase 2 (deferred; design seeds exist): D-A HITL respond-back · D-B OTLP ingest · D-C statusline tee · D-D context attribution 7-category · D-E session replay/export HTML · D-F desktop/web-push alerting · D-G multi-machine aggregation · D-H PI RPC control plane · D-I personality layer (off by default) · D-J retention/pruning UI · D-K AI one-line summaries (opt-in, cached, Haiku-class — the one Phase-2 feature that makes an outbound call; gated + labeled).

---

## 15. Known gaps & accepted risks (post-grill; honest list)

- K1: Hook-event coverage is version-dependent (14 today; doc shows 29 on newer builds) — installer is conservative; custom-kind passthrough stores unknown events unlabeled until a parser rev.
- K2: Tail-only deployments cannot see permission-wait directly; the 5s-inferred needs_you heuristic has false positives — mitigated by the **separate counting/sorting + inferred tick** (§6.1, §9.2) and by recommending the hooks installer.
- K3: Event **counts** may double-list the same moment as two rows (push+tail) when no `nat_key` matches; **money never double-counts** (election, §5.3). Accepted for v1, surfaced.
- K4: CC pricing is computed (no costUSD in transcripts) — correctness depends on the pricing table; mitigations: **pinned** ccusage parity, provenance + unpriced labels, editable table, variant-guarded matching.
- K5: PI `seq` exists only via our extension; PI tail rows have seq=null and rely on event_id determinism; push+tail enrichment matching uses responseId/message-id which PI could change across versions (`data_version` armor + the quarantine-unkeyed default apply).
- K6: status timer sweep is 5s — needs_you detection latency up to ~5s; acceptable vs the 20-min silent waits it eliminates.
- K7: Single-container ⇒ tailer + ingest + SSE **share one process and one failure domain** (§2). A tailer bug *could* affect ingest — mitigated by the error-bounded tailer loop (crash → logged + restarted internally, not in the request path) + module isolation; but this is a shared domain, not three independent ones (the guarantee wording is scoped accordingly, §1 G2/§9 capture-path claim).
- K8 (new): the trust model is **single-user perimeter** (§0) — ARGUS does not defend content confidentiality or API access against a hostile local process. Stated as a deliberate scope, not a defect.
- K9 (new): `thinking` and a few PI tail line types are mapped speculatively (§4.4) pending verified PI payload samples; until the fixtures land they're `reserved`/`custom`, never silently dropped.
- K10 (new): native CC http hooks are unverified for collector-down behavior → opt-in only (§12.12); the small spawn-cost win doesn't justify defaulting to unknown failure semantics under G3.

---

## Appendix A — provenance

This is v2. v1 (the grilled draft) and the full audit are preserved:
- Audit narrative (13 findings, fixes): `__solutions/argus-design-grill/grill-report-narrative.md`
- Machine record (tree + rulings + panel + raw 55 output): `__solutions/argus-design-grill/grill-report.md`, `tree.json`
- Change log v1→v2: `__solutions/argus/design/CHANGELOG.md`
- 17 spawned follow-up questions remain queued for a round-2 grill against this v2.

## Appendix B — implementation errata (core build, `app/` tag core-v0.1)

Contract clarifications discovered while building Plan 1 (the core engine) under two-stage review. Each is implemented + test-pinned in `app/`; the design text stands EXCEPT as refined here. Plans 2–4 must honor these.

1. **§11.3 + §5.3 — redaction preserves identity.** `ARGUS_REDACT_CONTENT=1` drops payload *bodies* but MUST preserve the structural identity fields `message.id` / `responseId` / `id` / `call_id` (string|number values only — objects are body-smuggling and drop). Without this, every usage row unkeys → quarantines → money zeroes. (Found as a live bug in review; pinned by regression test.)
2. **§5.3 — PI natural-key chain** is `responseId → message.id → id` (one hop wider than the stated "responseId else id"). Plan 2's PI parser must emit payload shapes whose push and tail forms resolve the SAME chain member, or keys split and money double-elects per path.
3. **§7 — variant pricing is exact-only.** Model ids carrying `[Nm]` / `-thinking` / `-YYYYMMDD` markers resolve via EXACT pricing rows only; they never prefix-match (even a marker-bearing prefix pattern). Stricter than v2's letter; safer.
4. **§6.1 refinements (all test-pinned):** terminal kinds (`session_end`/`agent_end`) are excluded from the *working*-window predicate (else `done` is unreachable for 60s after every clean exit; activity logically after an end still revives `working` — resumed sessions). The single terminal API-error (`kind:"error"`) is UNWINDOWED sticky — it outranks idle/done until a later successful activity (an errored-out session surfaces as error, by design). The ≥3-burst error rule remains window-bounded under pure recompute. Zero-event sessions resolve `done`. Confirmed attention anchors to the OLDEST unresolved request; inferred attention anchors to the NEWEST dangling tool_start (LAST_ACTIVITY semantics) — deliberately asymmetric. The inferred heuristic is path-agnostic (§6.4 degradation, not a tail-only feature). Known design question, unresolved: `stop`/`turn_end` idle has no upper bound and outranks done.
5. **§8.2 — replay mechanism.** Implemented as server-side paged full replay (500-row pages) bounded by the 1MB slow-client kill, rather than "cap one batch + client paginates." Same convergence guarantee. The slow-client buffer DECAYS on successful writes (never zeroes) and the stream adapter MUST return write()=false iff queued under backpressure — that signal is load-bearing for the kill.
6. **§8.1 hardenings:** query-string tokens authorize ONLY the read class (stream); unknown auth classes fail closed (403); absent headers are null, never "". Mutating routes are additionally Host-gated. `ARGUS_TOKEN` is THE on/off switch (`ARGUS_INGEST_TOKEN` alone = off + config smell).
7. **§6.4 — gap conventions:** collector-wide gaps store `source: "all"` in the gaps table; the synthesized `gap` EVENT rides source "cc" with the original preserved in payload; collector-level gaps use the `_collector` session convention (resolves to done via the silence ladder within a sweep or two). Restart detection ignores corrupt `last_alive_at` (NaN guard) and the server stamps `last_alive_at` immediately after boot-time detection (double-record guard).
8. **§5.2 — writer failure semantics:** flush failure requeues the batch in order with byte accounting restored; retry is traffic-driven (no hot timer loop on a dead DB); `lastFlushError` is surfaced via /api/status (clear-on-success semantics: still TODO §10.4). The onFlush callback is exception-isolated — a derive/SSE bug can never strand queued events.
9. **Plan 2 obligations:** tail event_id DETERMINISM is the entire tail-replay dedup guarantee (same file line → same event_id → INSERT OR IGNORE); large tailer replays should chunk ingest() calls (~500 items) to bound event-loop stalls; the registry tailer populates sessions liveness (pidFreshMs) which core leaves null.
10. **Plan 4 obligations:** decide `lastFlushError` clear-on-success; add `idx_events_elected_ts (elected, ts)` when usage/blocks aggregates outgrow full-scan; the 4MB batch cap 413s at the route layer (UTF-16 estimate convention); `/healthz` 503s on db failure (monitor-keyed).
11. **Plan 2 obligation — `agents`/`tasks` maintenance.** Core never writes the `agents` or `tasks` tables (the §8 session-detail "agents tree + tasks" returns `[]` today). The data sources are already-ingested events (`subagent_start/stop` + agent_id fields → agents; `task_update` → tasks); Plan 2 adds the derive maintenance alongside its parsers (which deepen the same identities via meta.json/tasks files per §4.2a). Explicit deferral — flagged by the final core review.
12. **§5.4 nuance — prune vs live-session totals.** Session ROWS survive pruning, but a still-active session whose old elected events are pruned has its rollup totals recomputed DOWNWARD on the next sweep (totals are derived from surviving elected rows, not frozen). §5.4's keep-forever promise covers the row, not the historical totals, for sessions that outlive the retention window. Plan 4's retention UI must state this. Also: `unkeyed_usage_rows` is a monotonic all-time counter — after a prune it overstates current uncounted rows; Status-page wording should say "all-time".
13. **§6.1 view-window edge.** Status derivation reads the last 200 events per session; a session with >200 events after an unresolved permission_request could scroll the request out of view and spuriously clear needs_you. Unlikely at human scale (200 events ≈ many minutes of frantic tool use during a WAIT), but Plan 2/3 should keep it in mind; the cheap hardening is a dedicated unresolved-attention lookup unbounded by the window if it ever bites.
14. **§4.1 + §5.3 — PI epoch-seq-reuse data loss (discovered Plan 2, Task 9).** The PI extension stamps a monotonic per-session `seq` starting at 1 on `session_start`; but `session_start` fires with `reason:"resume"`/`"reload"`/`"fork"` on the SAME `session_id` (verified: PI 0.78.1 `SessionStartEvent.reason` enum). When that happens, `seq` resets to 1 while the session_id is unchanged, so the new epoch's low-seq push rows COLLIDE with the prior epoch's under `UNIQUE(source, session_id, seq) WHERE seq IS NOT NULL` → `INSERT OR IGNORE` silently DROPS them. The events are lost entirely (no row), not merely mis-counted: a resumed PI session's first few turns vanish from capture until seq climbs past the prior epoch's max. The tail path is unaffected (PI tail rows carry seq=null and key on responseId/entry-id, §4.4). Mitigations in place: Task 9's `SeqTracker.noteBatch` filters null rowids so the drop can't corrupt gap detection; the tailer backfills file-resident PI kinds (R in §4.4) so most lost content is recoverable. UNRESOLVED remediation (a future plan/decision, NOT v1-blocking): give PI push rows an epoch discriminator in their identity — e.g. fold a per-`session_start` epoch counter into the seq-unique key, or stamp `(session_id, epoch, seq)` — so resumed-session early turns ingest instead of colliding. Until then, this is a stated PI-resume capture gap, surfaced (not silent), and bounded to the push path's non-file-resident kinds (turn boundaries) within the reused-seq window.
15. **§3.3 + §5.2 — cold-start backfill is a synchronous bounded-but-blocking drain (discovered Plan 2, Task 15 live smoke).** The tailer's `drain()` loops `processFile` over the dirty set with NO `await` between files; the §5.2 backpressure path (`writerDepth > HIGH_WATER`) *halts* the loop rather than *yielding*. So a cold start drains the entire admitted set (bounded by `ARGUS_MAX_WATCHED`, default 2,000, within `ARGUS_TAIL_WINDOW_DAYS`, default 30) in ONE uninterrupted synchronous pass on the main loop — and Bun's HTTP `fetch` shares that loop, so the API is unresponsive until backfill finishes. Verified live: a real `~/.claude` (≈19k files) drove the DB to 228 MB with HTTP unanswered during backfill; the deck appears "hung" on first run even though it self-recovers and never drops data (offsets advance only on accepted ingest). This is a CONSEQUENCE of the pause-not-yield design that gives §5.2 its clean backpressure semantics — it is a known, designed property, not a bug, but the high defaults make the blocking path the DEFAULT first-run path on a heavily-used install, which contradicts the "zero-config, nothing to install" first-impression the README sells. No money-path or correctness risk — purely startup responsiveness. Mitigations: bounded configs (`ARGUS_TAIL_WINDOW_DAYS=7`, smaller `ARGUS_MAX_WATCHED`) shrink the first-boot candidate set with little capture loss. **Plan 4 perf fix (the real remediation):** chunk the drain across event-loop turns — yield (`await Promise.resolve()` / `setImmediate`) every N files or per ingest-chunk in `drain()`, and/or cap files-per-pass, so HTTP stays responsive during backfill; consider a smaller default window. Also (CI note): a repo-root `bun test` crawls the gitignored `__references/` third-party clones and falsely reds (a better-sqlite3/Node mismatch unrelated to ARGUS) — the runner must scope to `app/test`. **RESOLVED (Plan 4, Task 1, tag `ops-v0.4`):** `drain()` now yields a macrotask (`await new Promise(r => setTimeout(r, 0))`) every `DRAIN_YIELD_EVERY = 50` files, so cold-start backfill no longer wedges Bun's HTTP loop; the §5.2 pause-not-yield backpressure (`writerDepth > HIGH_WATER` → return) is UNCHANGED and orthogonal (the yield governs *cooperation*, the pause governs *what drains*). Pinned by `test/tailer-drain-yield.test.ts` (proves a macrotask queued before `drain()` runs mid-drain, not after — and the review empirically established `setTimeout(0)` is required, a `Promise.resolve()` microtask does NOT let the HTTP callback run). The high defaults (`ARGUS_MAX_WATCHED=2000`/`ARGUS_TAIL_WINDOW_DAYS=30`) are unchanged, but the first-boot scan now stays responsive (a 1.5 GB / 2414-file real-`~/.claude` scan exceeds the compose 5 s healthcheck probe → `docker-compose.yml` sets `start_period: 120s` to grace it; see item 18).
16. **Capture-plane build clarifications (consolidated, Plan 2 tag `capture-v0.2`).** Smaller contract refinements discovered while building the capture plane under two-stage review; each is implemented + test-pinned in `app/` and stands as a binding clarification (Plan 3/4 inherit them):
    - **(a) §5.3 tail event_id shape.** `EnvelopeSchema.event_id` is `z.string().uuid()` and a raw 40-char sha1 hex FAILS it (verified). Tail ids are therefore sha1 digests reshaped into uuid form (`uuidShape`: version nibble forced `4`, variant `a`); deterministic, schema-valid, ~118 bits retained (the shaping drops 1 nibble — cosmetic; the regex `…-4xxx-axxx-…` + determinism + uniqueness is the contract, proven collision-free at 500k distinct inputs).
    - **(b) §5.3 offset-id + §3.3 reread invalidation.** The uuid-less-line offset id folds the FILE PATH into the digest (CC subagent transcripts share `session_id` with the main file, so the §5.3 letter's `source∥session∥offset` collides across files). Reread-invalidation has no schema home in core (events carry no `file_path`), so a new `tail_rows(file_path, event_id)` table tracks ONLY offset-derived (elect-self, unkeyed, money-irrelevant) ids; keyed/uuid ids survive rereads untouched. The first-1k head-SHA rewrite check compares at the PREVIOUSLY-hashed prefix length `min(1024, cur.size, st.size)` (NOT current size) — else append-only growth under 1 KB false-positives as a rewrite; inherent blind spot remains a same-first-1KB-prefix + larger rewrite (pre-existing 1KB-head design limit).
    - **(c) §4.4 CC-tail mapping nuances.** `isMeta` user lines are skipped as `user_prompt` (injected context, not human prompts — they still emit tool_end for any tool_result blocks). API-error assistant lines map to kind `error` via `isApiErrorMessage`. CC tail produces `model_change` only via a literal `model` line type (none observed on 2.1.170; the §4.4 "mode/model" cell is otherwise `custom`). CC `agent-*.meta.json` carries NO end marker (verified 2.1.170) → `agent_end` stays push-only for CC tail; `agent_start` is also produced by `cc-meta.ts` outside the four kind-maps (covered redundantly by EXT_KIND_MAP — if EXT ever drops it, the exhaustiveness test would flag a false gap). `contentEventId`'s `parts.join("|")` is delimiter-ambiguous for fields that could contain literal `|` (no live consumer passes such fields).
    - **(d) §12.13 installer — marker-by-shape.** Argus hook entries are identified STRUCTURALLY (`isArgusEntry`: command references `argus-cc-shim.mjs`, or http URL pathname is exactly `/api/ingest/cc`, port-agnostic) rather than by injecting a "structured marker field" into CC's hook objects — adding an unknown key risks an unverified CC schema-strictness break; shape-matching satisfies the identify/reverse contract with zero schema risk. A non-plain-object (e.g. array) `settings.hooks` is reset to `{}` on install (else event keys attach as non-index array props that `JSON.stringify` drops → a silent zero-hook no-op).
    - **(e) §3.1 shim — argv URL + self-contained timeout.** The command-mode shim accepts a single quoted absolute URL as `argv[2]` (the only way a custom port reaches a command-mode hook; §12.9's "no argv" is relaxed to one quoting-safe URL, default stays hardcoded). A 4 s `unref()`'d watchdog bounds the shim's worst case even if stdin never EOFs — G3's exit-0 guarantee is self-contained, not reliant on CC closing the pipe.
    - **(f) §3.2/§3.5 PI extension.** The `unhandledRejection` guard the extension installs is PROCESS-WIDE (it changes default-crash behavior for the whole PI process, not just argus) — §3.5 names this residual; the blast radius is the entire host process, mitigated by being additive (never removes other listeners) and swallow-and-count only. The extension's ring-buffer flush is single-flight + order-preserving (a naive `ring = batch.slice(-ringMax)` overwrites unsent events; re-entrant `flush()` from the 50-cap must share one in-flight promise or overlapping async flushes clobber state). The PI push natKey is effectively single-member `responseId` (PI 0.78.1 assistant messages have no `message.id`), which is the complete key in practice. Repo: `tsconfig.json` `include` gains `"integrations"` so the TS extension typechecks; the `.mjs` shim/installers ship a sibling `.d.mts` so their static test imports don't trip `tsc` TS7016.
    - **(g) §4.2a `transcript_path` — upsert, not conditional UPDATE (whole-repo review).** Setting `sessions.transcript_path` from the cc-main file must UPSERT (create a minimal session row if absent), not `UPDATE … WHERE transcript_path IS NULL` — on the first drain the sessions row may not exist yet (derive's onFlush / `processRegistry` can run AFTER cc-main in the dirty set), so a bare UPDATE no-ops and later drains early-return on no-new-lines and never retry, leaving the column null forever. The upsert creates `(session_id, source='cc', transcript_path, status='unknown', session_version=0)` and derive's later writes COALESCE/overwrite the derived columns. Display-only (the §4.2a column feeds the UI "copy resume command") — no money/status impact; fixed + test-pinned at `capture-v0.2`.
    - **(h) §4.4 cell correction — PI-tail `agent_start` is not produced.** The §4.4 matrix lists a PI-tail `agent_start` producer ("message agent field"), but `parsePiLine` emits `assistant_message` with `agent_id` populated, never a distinct `agent_start` kind — so `maintain.ts` (which creates `agents` rows only on `agent_start`/`subagent_start`) does NOT populate the `agents` table for PI subagents via tail. Bounded by K9 (no PI agent fields observed across 351 live files, PI 0.78.1); CC subagents populate correctly via `cc-meta.ts`. If verified PI subagent payloads ever land, `parsePiLine` needs an `agent_start` emission (or `maintain` a PI-specific path). Display/tree-completeness only — no money/status impact.
17. **UI-build clarifications & display-plane deferrals (Plan 3, tag `ui-v0.3`).** Discovered building the §9 web UI under two-stage review; each is display-plane only (no money/status/election impact) unless noted. Plan 4 or a future UI pass owns the deferred items.
    - **(a) GET / 403 fix.** §8.1's `classify()` mapped every non-API GET to `unknown_class` (fails closed → 403), so the SPA could not be served at all. Plan 3 added a `"static"` auth class (always-allow, no token, exempt from the Host guard — loopback assets carry no secrets; behaves like `health`) and a catch-all static route in `api.ts` serving `web/dist` with SPA fallback. A path-traversal guard (`normalize` + containment check) is load-bearing in `static.ts`. The catch-all explicitly guards `/healthz`, `/api`, and `/api/*` so unmatched API paths still return JSON 404, never the SPA shell. `staticDir`/`ARGUS_STATIC_DIR` wired in `server.ts` (defaults to `<server>/../web/dist`; absent dir → API-only mode, no crash). This is the one CORE-surface change Plan 3 made; server suite grew from 192 to 199 tests, all green.
    - **(b) `/api/status` missing §9.2 STATUS fields.** §9.2 names `schema_rev`, `ccusage_pin`, install-state, and prune-preview for the Status view. Only `schema_rev` existed in the backend (db meta) and was added to `/api/status` (additive, no schema change). `ccusage_pin` (pricing pin), install-state (integration install detection), and prune-preview (retention preview) have no backend source — DEFERRED to Plan 4, which owns the retention/install surfaces. Also, §9.2 STATUS names backup-dir size and projected-days-growth (not in `/api/status`: only `db.size_bytes`/`wal_bytes`/`events_per_day`) and last-CC-hook/last-PI-batch (those live in `/healthz` as `ingest.lastCcAt`/`lastPiAt`, not `/api/status`) — the Status view omits these fields, backend-limited, Plan 4. **PARTIALLY DISCHARGED (Plan 4, Tasks 2/4, tag `ops-v0.4`):** `/api/status` now exposes (additively, no schema change) a `disk{}` block (`db_bytes`, `wal_bytes`, `backup_bytes`, `soft_limit_bytes`, `projected_days`) and a `backup{}` block (`last_backup_at`, `last_backup_ok`, `last_backup_error`) and `writer.degraded` (the §10.4 disk-full read-only latch) — so backup-dir size + projected-days-growth + degraded-state are now surfaced (web `StatusView` renders the new rows; `projected_days` is null on an idle DB to avoid max-pessimism). STILL DEFERRED (no backend source, a future plan): `ccusage_pin` (needs a pricing-table pin readout), install-state detection (needs an integration-probe endpoint), prune-preview (needs a retention dry-run endpoint), and the client SSE token wiring of (g) for the remote/tunnel case.
    - **(c) FLEET card "current tool line" → title/cwd.** §9.2 FLEET card anatomy lists a "current tool line", but `current_tool` exists only on `agents` rows, not the `sessions` row — a session has no single current tool (its subagents each have one). The card shows `title ?? cwd` instead. Surfacing a session-level current tool would require a derive change (e.g. most-recent active agent's tool); deferred.
    - **(d) FLEET card gap-band mini-timeline deferred.** §9.2 says "gap bands appear inline on a card's mini-timeline" — v1 cards have no mini-timeline; gaps surface on Session Detail (hatched bands in the Timeline tab), Status (open gaps list), and Live Tail (gap banner). A per-card mini-timeline is a future enrichment.
    - **(e) SESSION DETAIL v1 fidelity (ratified).** Transcript tab = raw expandable event rows (the events ARE the transcript source), not a formatted prose conversation. Timeline tab = lane lists (tools / a separate amber permission-wait lane / hatched gap bands), not a time-scaled Gantt. Context tab = compaction markers (live context pct is in the header gauge), not a full pct timeseries. All three are deliberate v1 reads consistent with §14's Phase-2 list (session replay/export + context attribution deferred there).
    - **(f) SESSION DETAIL header shows `model_last` (singular).** §9.2 says "model history" but the `sessions` row persists only `model_last` — there is no model-history field in the contract. Surfacing true history would require a server/schema change (a per-session model log); deferred, display-only.
    - **(g) Client SSE auth/token unwired (v1 loopback only).** The web client opens `/api/stream` and fetches `/api/snapshot` etc. with no `?token=` / `x-argus-token`. v1 targets the default local loopback deck (`adminToken` off → reads open). The token-on / SSH-tunnel / tailscale path (§11.1, §8.1 browser-token) would require the UI to prompt, hold the admin token in `sessionStorage`, and pass it on the SSE query and fetch headers — deferred to Plan 4 (the deployment/remote surface).
    - **(h) LIVE TAIL new-source-app toast deferred.** §9.2 mentions a toast on the first event from a new `source_app` — a nice-to-have; no toast library is in v1 deps. Deferred.
    - **(i) Verification-command correction.** A bare repo-root `bun test` does not correctly exercise the web suite: (1) it crawls the gitignored `__references/` clones and falsely reds (already noted in item 15); (2) the web component tests run under Vitest + jsdom and MUST be run with `cd app/web && bun run test`, NOT `bun test` — Bun's native runner has no DOM and reports "document is not defined" false failures. Authoritative commands: server suite = `cd __solutions/argus/app && bun test ./test`; web suite = `cd __solutions/argus/app/web && bun run test`; e2e = `cd __solutions/argus/app && bun run test:e2e`.
    - **(j) Tailwind v4 token tree-shaking (build gotcha).** Tailwind v4's `@theme` block tree-shakes custom properties not referenced by a generated utility class OUT of the production CSS. ARGUS consumes design tokens almost entirely via arbitrary-value classes (`bg-[var(--color-surface)]`) and inline styles — not via generated utilities — so tokens MUST be declared in a plain `:root {}` block (always emitted unconditionally), not `@theme`, or they vanish from `dist/` and render as `transparent` in production while appearing correctly in dev (the Vite dev server does not tree-shake `@theme`). Discovered and fixed during Plan 3 Task 3; the `src/index.css` `:root` block is the binding location for all §9.3 design tokens.
18. **Ops-packaging clarifications & accepted deferrals (Plan 4, tag `ops-v0.4`).** Discovered building the §10 Docker/compose/batch/verify ops surface under two-stage review; each is implemented + (where testable) pinned in `app/`, or a stated accepted deferral. No money/status/election impact — ops/deploy/verify plane only.
    - **(a) §11.2 enforcement model — static-source grep is the mechanical gate; the SYN-counting sidecar is the deferred ideal.** §11.2 describes verifying zero egress "via a sidecar that counts blocked SYNs on an internal network." Plan 4 implements the guarantee as a **static source scan** (`scripts/egress-smoke.mjs` → `scanForExternalHosts`): it asserts NO external-host literal (`http(s)://` other than `127.0.0.1`/`localhost`) appears in any shipped source — `src/` + `web/src` (`.ts`+`.tsx`) + `integrations/` (`.ts`+`.mjs`). This is the load-bearing, deterministic, every-run gate (run in `verify.bat` smoke, pinned by `test/egress-static.test.ts` which plants a leak and proves the scan catches it). The container-runtime leg (`docker exec … wget example.com`) is CORROBORATING-ONLY and explicitly NOT gated on — on a default bridge network egress is permitted, so the wget may succeed without ARGUS ever calling out; the script reports that observation as a NOTE. **A review (Plan 4 verify-suite) initially found the static gate was a no-op** (the comment-stripper `replace(/\/\/.*$/,"")` truncated each line at the `//` inside `https://` before the host-regex ran → it green-lit a tree containing `fetch("https://evil.example.com")`); fixed (`codeOf` skips whole-line/block comments, then strips only a non-`://` trailing `//`) and regression-pinned. **ACCEPTED DEFERRAL:** the rigorous internal-network/no-egress run with a SYN-counting sidecar that fails on an *attempted* outbound connection is NOT implemented (it is environment-specific and the static gate already prevents any code path from calling out at the source). If a future plan wants the runtime "attempt fails" assertion, add `docker network create --internal` + attach argus with the port still published + assert the in-container external connect fails. The contract now matches the code: static-source scan is the §11.2 mechanical enforcement; SYN-counting is the documented future hardening.
    - **(b) §10.5 ccusage-parity coverage gap (precise).** §10.5's smoke inventory names "ccusage parity on the vendored corpus against `ccusage_pin`." That EXACT test does not exist: `cost.test.ts` proves the pricing *engine* (exact>prefix lookup, `[Nm]`/`-thinking`/`-date` variant exact-only guard per §7, 4-class cost math, provider scoping) against seeded rows, but there is NO test replaying a vendored ccusage corpus against a `meta.ccusage_pin` (grep `test/` → zero `ccusage`/`ccusage_pin`/`corpus` matches; `ccusage_pin` is referenced nowhere in the app — it is an unimplemented §9.2 STATUS field, see 17b). The `verify.bat` §10.5 traceability comment is corrected to say `ccusage parity (pricing math/lookup) → cost.test.ts` and to note the corpus-vs-pin replay is a documented gap. ACCEPTED DEFERRAL: a true corpus-parity fixture (capture ccusage's output on a known transcript set, pin it, assert ARGUS's cost engine matches row-for-row) is a future addition; the engine contract is otherwise fully pinned.
    - **(c) §13 ingest throughput — measured reality is ~1.3–1.45k ev/s, BELOW the ≥2000 target (honest, not massaged).** The `[bench]` ingest harness (`scripts/bench/ingest-rate.mjs`, opt-in via `verify.bat --bench`) measures ~1300–1450 ev/s on a fresh DB on this hardware, and throughput DEGRADES sharply across repeated runs against a persistent volume (e.g. 1335→330→207 ev/s over three back-to-back 20k runs). Root cause: the server commits 200-row transactions SYNCHRONOUSLY (one `bun:sqlite` txn per flush, `maxBatch=200`) before returning the ingest response, so per-transaction WAL-append/fsync cost grows with DB size; election is O(1) and NOT the bottleneck (the bench payload is `{}` → `natKeyOf` null → the cheap self-elect path). The harness is REPORT-ONLY (prints the measured rate + PASS/BELOW verdict, exits 0; `BENCH_STRICT=1` makes below-target a hard gate) — the number is real, surfaced in `scripts/bench/README.md`, not tuned to pass. §13 benches are opt-in and NOT smoke-gating, so this does not block `ops-v0.4`. **REMEDIATION (a future plan — perf change beyond Plan 4's ops scope):** ack-on-queue-admission + flush asynchronously, OR a larger `maxBatch`, OR `PRAGMA wal_autocheckpoint`/`synchronous=NORMAL` tuning. The other §13 benches (SSE ≤50 ms post-commit, 1M-row query <100 ms, cc-shim p95 ≤500 ms) are documented honest stubs in `scripts/bench/README.md` (hardware-gated, fill-when-needed); Playwright first-paint (≤1 s, ~110 ms observed) is already measured by the Plan-3 e2e.
    - **(d) §12.12 native-http hook gate — RESOLVED-AS-DEFERRED (default command-shim is proven; native-http stays opt-in).** §12.12 keeps native CC http hooks opt-in (`--http`) until a behavioral test proves a native http hook is non-blocking + bounded when the collector is down. The DEFAULT path — the command-mode shim — is already characterized in `test/shim.test.ts`: collector-down → exit 0, fast, silent (<3 s); collector-hangs → fetch abort ~1500 ms, exit 0; a 4 s `unref()`'d watchdog ceiling under CC's 5 s hook timeout. So the safe default is pinned. The native-http-as-DEFAULT gate requires a live CC hook dispatcher (or a faithful simulation of CC's own dispatch-timeout behavior) and was NOT fabricated; native-http remains opt-in via `--http`, which §12.12 already mandates as the safe posture. No code change; recorded here.
    - **(e) Cold-start vs the compose healthcheck (the start_period story).** The B15 drain-yield (item 15, RESOLVED) keeps HTTP responsive during backfill, but a very large `~/.claude` (observed: 1.5 GB / 2414 files) still takes longer than a tight healthcheck probe to first-answer under load, so `docker-compose.yml` sets the healthcheck `start_period: 120s` (not the 5 s default) to grace the first-boot scan — the container is not marked unhealthy while it backfills. `verify.bat`'s ephemeral-compose wait loop allows up to ~50 polls for the same reason. Operators on a heavily-used install should still consider `ARGUS_TAIL_WINDOW_DAYS=7` / a smaller `ARGUS_MAX_WATCHED` to shrink the first-boot candidate set (item 15 mitigations).
    - **(f) Batch-file CRLF is a checkout-durability hazard, fixed at the `.gitattributes` layer.** The §10.2 batch control surface (`*.bat`) MUST be CRLF or `cmd.exe` misparses (surfaces as `'tlocal'`/`'shd' is not recognized` — split `setlocal`/`pushd`). The Write/Edit path emits LF, and a repo `* text=auto eol=lf` catch-all RE-NORMALIZES a manually-fixed CRLF file back to LF on the next checkout — so the durable fix is a `app/.gitattributes` rule `*.bat text eol=crlf` / `*.cmd text eol=crlf` (added BEFORE the batch files normalize on add). Verify with `git ls-files --eol <f>.bat` → `i/lf w/crlf attr/text eol=crlf`. Also inside a batch `if (...)` block prefer separate-line `popd`/`exit /b` over `&`-joins, and use `ping -n N 127.0.0.1 >nul` not `timeout /t N >nul` for waits (`timeout` errors "Input redirection is not supported" + returns instantly when stdin isn't a real console, e.g. under a harness — silently turning a wait-loop into a no-op). All 12 `.bat` files + `verify.bat` follow this; the two-stage quality review verified CRLF, `.gitattributes` override, `ping`-not-`timeout`, popd-balance on every exit path, and `call`+`!errorlevel!` capture are all correct.
    - **(g) Compose smoke seeds via the ungated `/api/ingest/cc` route.** §10.5's compose smoke is "ephemeral compose up + seed + assert /api/snapshot + /api/status shape." The seed (`scripts/seed-smoke.mjs`) posts minimal CC envelopes to `/api/ingest/cc` (auth-class `ingest`, NOT the demo-gated `generic` `/api/ingest` which 403s without `ARGUS_DEMO=1`), so the smoke seeds a non-demo container without flipping the demo gate; `verify-shape.mjs` then asserts `sessions.length ≥ 1` + `today.events ≥ 1` + numeric `today.{cost_usd,tok_total,events}` so the shape-assert exercises POPULATED data, not an empty DB. (Build note: a `process.exit()` after several `undici` fetches trips a Node-v24/libuv `UV_HANDLE_CLOSING` abort on Windows → the seeder drains naturally with `Connection: close` instead of force-exiting.)
    - **(h) Pre-existing test-helper temp-dir leak (flagged, NOT in Plan 4 scope).** Incidentally surfaced during the verify-suite review: `test/helpers.ts` creates `mkdtempSync(tmpdir(), "argus-")` per DB-helper call with no registration/cleanup, accumulating `argus-<rand>` dirs in `%TEMP%` (thousands over the suite's lifetime). It is NOT introduced by any Plan-4 change and does not affect correctness or any gate — recorded as a separate housekeeping ticket for a future cleanup (register + `rmSync` in an `afterEach`, or a shared teardown). The Plan-4 additions (`egress-static.test.ts`, etc.) clean up after themselves (verified delta 0).
