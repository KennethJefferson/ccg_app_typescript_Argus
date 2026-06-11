# ARGUS — Design v1
## A web-based, Docker-hosted observability deck for local Claude Code + PI agents

Status: DRAFT for grill. Date: 2026-06-10. Research provenance: `__research/00-SYNTHESIS.md` (+ 01–08).
Naming: Argus Panoptes, the hundred-eyed watchman. Tagline: "Every agent. Every move. Live."

---

## 1. Goals and non-goals

### 1.1 Goals
- G1: One web deck showing every Claude Code (CC) and PI agent on this machine — live state, history, cost — grouped attention-first (Needs You → Working → Idle → Done).
- G2: Zero-config baseline: with NO changes to any agent config, the deck shows history + liveness by reading agent data dirs through read-only mounts. Push integrations (CC hooks, PI extension) are optional upgrades installed by the user via shipped installers.
- G3: Observability can never harm the observed: emitters are fire-and-forget, always-exit-0, byte-capped, and the system makes zero LLM calls and zero external network calls by default.
- G4: Numbers users can trust: cache-class-correct pricing, ccusage-parity 5h-block math, provenance label (reported/computed) on every dollar figure.
- G5: Premium dark "mission control" aesthetic per the design tokens in §9 — restrained luxury, not neon clutter.
- G6: In-harness: every read the UI performs is a plain documented HTTP endpoint usable by agents/scripts (curl-able).

### 1.2 Non-goals (v1)
- NOT an orchestrator: Argus never spawns, wraps, steers, or blocks agents (the omnara postmortem rule: observe, don't wrap).
- NOT multi-machine: single host. NOT a SaaS: no accounts, no cloud.
- NOT a transcript replacement: deep content lives in the source JSONL; Argus stores events + bounded excerpts.
- No HITL respond-back, no OTLP ingest, no alert push in v1 (Phase-2 list in §14).

---

## 2. System overview

```
┌─ host (Windows 11) ─────────────────────────────────────────────────────────┐
│  Claude Code ──hooks (14 events, async node shim or native http)──┐         │
│  PI (TUI/headless) ──global extension argus-pi.ts (batched POST)──┤         │
│  ~\.claude\** , ~\.pi\agent\** (read-only bind mounts)            │         │
│                                                                   ▼         │
│  ┌─ Docker: service "argus" (Bun, one container) ────────────────────────┐  │
│  │  Ingest API (POST /api/ingest)  ←——————————————————————— 127.0.0.1:27487 │
│  │  Tailer module (chokidar usePolling over /host/claude, /host/pi)      │  │
│  │  SQLite WAL @ /data/argus.db (named volume argus-data)                │  │
│  │  Derive engine (status machine, cost, context, rollups)               │  │
│  │  SSE /api/stream (cursor = rowid; Last-Event-ID resume)               │  │
│  │  Static UI (React SPA, built, served by same process)                 │  │
│  └────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

- One container, one process, one DB. Server: Bun + Hono + bun:sqlite. UI: React 19 + Vite + Tailwind v4 (built at image build; served static).
- Port: container 27487, published as `127.0.0.1:27487:27487` (loopback only). Server binds `0.0.0.0` inside the container (required for Docker publish); exposure is controlled at the publish layer.
- All host-side emitters target `http://127.0.0.1:27487` explicitly — never `localhost` (Node ≥17 resolves localhost to ::1 first; undici does not reliably fall back; documented prior incident class).

---

## 3. Capture plane

Three independent capture paths feed one ingest endpoint. Any subset may be active; each is sufficient for partial service, and together they are mutually gap-filling (§12.1).

### 3.1 CC hooks (push, real-time)
- Events wired (the 14 verified present in the installed binary v2.1.170): `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `Notification`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `TaskCompleted`, `TeammateIdle`. Installer writes ONLY events the installed binary supports (known-event allowlist keyed by `claude --version`, conservative fallback = the 14). Newer doc-only events (PostCompact, StopFailure, PermissionDenied, …) are forward-compatible: the envelope passes unknown `hook_event_name` through as `kind: custom` with the name preserved (§4.3).
- Mechanism: per event, an entry in `~\.claude\settings.json` `hooks` arrays (composing with existing entries — orca's hooks already coexist this way): `{"type":"command","command":"\"<abs path>\\argus-cc-shim.mjs\"","async":true,"timeout":5}` run via node. If the installed CC supports `{"type":"http"}` hooks (probe at install by version), the installer uses `{"type":"http","url":"http://127.0.0.1:27487/api/ingest/cc"}` instead (zero spawn cost).
- Shim contract (`integrations/cc/argus-cc-shim.mjs`, single file, no deps): read stdin fully → wrap as envelope → `fetch POST http://127.0.0.1:27487/api/ingest/cc` with `AbortSignal.timeout(1500)` → swallow ALL errors → `process.exit(0)` unconditionally. Budget: node start ~50–200ms, async:true means CC does not wait. The shim never logs, never writes files, never reads anything but stdin.
- Identity: hook stdin carries `session_id`, `transcript_path`, `cwd`, `hook_event_name`, optional `agent_id`/`agent_type` (subagent context), plus event-specific fields (`tool_name`, `tool_input`, `tool_response`, `notification_type`, `trigger`, …). The shim forwards stdin verbatim as `payload` and hoists only `source_app` (= leaf dir name of `cwd`) and `ts`.
- Installer (`install-cc-hooks.bat` → `integrations/cc/install.mjs`): (1) backs up `settings.json` to `settings.json.argus-bak-<ts>`; (2) idempotent merge — removes any prior argus entries (matched by marker string `argus-cc-shim` or the argus URL) then appends fresh ones; (3) prints a unified diff and writes only on `--yes` or interactive Y confirm; (4) paths embedded fully quoted (the unquoted-hook-path incident class is known on this machine). Uninstaller reverses by the same markers.

### 3.2 PI extension (push, in-process, richest)
- File: `integrations/pi/argus-pi.ts`, installed by `install-pi-extension.bat` copying to `~\.pi\agent\extensions\argus-pi.ts` (global → covers every project). Modeled on disler's `pi-agent-observability` extension + the local `json-stream.ts` prototype.
- Subscriptions: `session_start`, `session_shutdown`, `before_agent_start` (boot snapshot digest: model, system-prompt sha256+bytes, skill/context-file names+sha256 — names and hashes only, never bodies), `agent_start`, `agent_end`, `turn_start`, `turn_end`, `message_end` (assistant only — NEVER `message_update`, the documented O(N²) firehose), `tool_call`, `tool_result`, `model_select`, `session_compact`. Per-turn metrics from `message_end.usage`: input/output/cacheRead/cacheWrite tokens + `cost.total` (PI computes cost itself) + latency-derived TPS.
- Delivery: in-memory queue, batch ≤50 events or 500ms, `fetch POST http://127.0.0.1:27487/api/ingest/pi` fire-and-forget with 2s abort; on failure keep ≤500 events ring-buffer (drop-oldest), retry next tick; `/healthz` probe with 3s abort at `session_start` only. Every handler body is wrapped in try/catch — a thrown handler would surface `extension_error` in the TUI, which violates G3.
- Seq: the extension stamps a monotonic per-session `seq` (uint, starts 1) enabling idempotent ingest and gap detection.
- Delight (optional, default on): `ctx.ui.setStatus("argus", "◉ argus")` when connected; cleared when unreachable. No widgets, no other UI surface.

### 3.3 Tailer (pull, zero-config, backfill + depth)
- Runs inside the server process. Watch roots (env-configured, RO mounts): `/host/claude/projects/**\*.jsonl` (+ per-session `subagents/agent-*.jsonl`, `agent-*.meta.json`), `/host/claude/sessions/*.json` (live registry: pid, status, updatedAt), `/host/claude/tasks/<sessionId>/*.json` (todos), `/host/pi/sessions/**\*.jsonl`, and IF present `/host/pi/telemetry/instances/*.json` (pi-telemetry heartbeats; treated stale after 10s per its contract).
- chokidar with `usePolling: true, interval: 400, binaryInterval: 1200` — inotify does NOT propagate reliably across Docker Desktop bind mounts; polling is a correctness requirement, not a preference. Watch scope limiter: only files with mtime within `ARGUS_TAIL_WINDOW_DAYS` (default 30) are watched; an initial full scan ingests history within the same window (configurable up to all-time for backfill runs).
- Incremental read state: per-file `(path, size, mtime, first1k_sha256)` stored in `tail_state`; on change, read from stored byte offset; on identity mismatch (rotation/rewrite — CC rewrites `sessions/<pid>.json` wholesale; PI rewrites tasks), reread whole file. Malformed/partial trailing lines are skipped silently and counted (`parser_malformed_lines`), never fatal — single-writer JSONL with torn tails is expected.
- Parsers: `parsers/cc.ts` (transcript line union: user/assistant/attachment/ai-title/mode/permission-mode/queue-operation/file-history-snapshot/…; typed after claude-code-log's Pydantic canon, translated to Zod) and `parsers/pi.ts` (v3 session format: session/model_change/thinking_level_change/message{user|assistant|toolResult|bashExecution|custom|branchSummary|compactionSummary}). Every parsed row carries the source file's `version` field and `data_version` (our parser schema rev) — drift armor per agentsview.
- The tailer emits the SAME canonical envelopes as push paths, marked `ingest_path: "tail"`. Dedup against push copies via §5.3 identity rules.

### 3.4 Liveness
- CC: `~\.claude\sessions\<pid>.json` registry (poll 2s): presence + `updatedAt` freshness = alive. PI: argus-pi heartbeat event every 30s while a session is open; or pi-telemetry instance files if present. Sessions with no liveness source degrade to event-recency heuristics (§6).

---

## 4. Canonical event envelope

### 4.1 Envelope (wire + storage, schema_version 1)
```jsonc
{
  "event_id": "uuid v4 (client-generated; server generates if absent)",
  "schema_version": 1,
  "source": "cc" | "pi",
  "source_app": "project name (leaf dir of cwd) — display grouping key",
  "session_id": "runtime session uuid",
  "agent_id": "subagent id | null (main thread)",
  "parent_agent_id": "for nested subagents | null",
  "seq": "uint, monotonic per (source, session_id) — push paths only; null from tailer",
  "ts": "ISO-8601 ms (emitter clock)",
  "kind": "see 4.2",
  "name": "tool name / hook name / event subtype for display",
  "payload": { "raw, source-shaped JSON (byte-capped per 11.3)" },
  "model": "model id | null",
  "provider": "anthropic | openai | … | null (PI multi-provider)",
  "cwd": "absolute project path",
  "usage": { "input": 0, "output": 0, "cache_read": 0, "cache_write": 0,
             "cost_usd": null, "cost_source": "reported|computed|null" },
  "ingest_path": "hook | ext | tail"
}
```

### 4.2 Kind enum (24)
`session_start session_end agent_start agent_end turn_start turn_end user_prompt assistant_message thinking tool_start tool_end permission_request permission_decision notification stop subagent_start subagent_stop task_update compaction model_change branch_nav error heartbeat custom`

### 4.3 Source mappings (normative)
- CC hooks: SessionStart→session_start · SessionEnd→session_end · UserPromptSubmit→user_prompt · PreToolUse→tool_start · PostToolUse→tool_end(status=ok) · PostToolUseFailure→tool_end(status=error) · PermissionRequest→permission_request · Notification→notification · Stop→stop · SubagentStart/Stop→subagent_start/stop · PreCompact→compaction(phase=pre) · TaskCompleted→task_update · TeammateIdle→notification(subtype=teammate_idle) · unknown→custom(name=hook_event_name).
- CC transcripts (tail): assistant lines→assistant_message (usage attached; tool_use blocks additionally emit tool_start identities for pairing) · user lines with tool_result→tool_end enrichment · user prompts→user_prompt · queue-operation/mode/permission-mode→custom · sidechain/subagent files→same kinds with agent_id from meta.json.
- PI extension: 1:1 by name (§3.2 list); `before_agent_start`→agent_start(payload=boot digest). PI tail: message{assistant}→assistant_message · message{toolResult}→tool_end · model_change→model_change · compactionSummary→compaction.
- Pairing rule: tool_start/tool_end pair on `tool_use_id` (CC) / `toolCallId` (PI), normalized to `payload.call_id`; unpaired tool_start older than 10min is rendered as abandoned (status=unknown), never blocks anything.

---

## 5. Storage (SQLite, WAL, synchronous=NORMAL)

### 5.1 Tables (DDL sketch; raw JSON + hoisted columns; `json_extract` for everything else)
```sql
events(  id INTEGER PRIMARY KEY,            -- rowid = global stream cursor (SSE id)
         event_id TEXT UNIQUE NOT NULL, schema_version INT, source TEXT, source_app TEXT,
         session_id TEXT, agent_id TEXT, parent_agent_id TEXT, seq INT,
         ts TEXT, received_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
         kind TEXT, name TEXT, model TEXT, provider TEXT, cwd TEXT,
         tok_in INT, tok_out INT, tok_cache_r INT, tok_cache_w INT,
         cost_usd REAL, cost_source TEXT, ingest_path TEXT,
         payload TEXT NOT NULL, data_version INT);
  -- indexes: (session_id, id), (kind, id), (source_app, id), (ts), UNIQUE(source, session_id, seq) WHERE seq IS NOT NULL
sessions(session_id TEXT PRIMARY KEY, source TEXT, source_app TEXT, cwd TEXT,
         transcript_path TEXT, pid INT, started_at TEXT, last_event_at TEXT, ended_at TEXT,
         status TEXT,                      -- derived, 6.1
         status_changed_at TEXT, attention_since TEXT,
         model_last TEXT, context_used INT, context_window INT, context_pct REAL,
         title TEXT, git_branch TEXT,
         tok_in INT, tok_out INT, tok_cache_r INT, tok_cache_w INT, cost_usd REAL,
         tool_count INT, error_count INT, compaction_count INT,
         data_version INT, parser_malformed_lines INT);
agents(  agent_id TEXT, session_id TEXT, type TEXT, name TEXT, parent_agent_id TEXT,
         status TEXT, current_tool TEXT, started_at TEXT, ended_at TEXT,
         tok_total INT, cost_usd REAL, PRIMARY KEY(agent_id, session_id));
tasks(   session_id TEXT, task_id TEXT, subject TEXT, status TEXT, updated_at TEXT,
         PRIMARY KEY(session_id, task_id));
model_pricing(pattern TEXT PRIMARY KEY, in_per_mtok REAL, out_per_mtok REAL,
         cache_r_per_mtok REAL, cache_w_per_mtok REAL, context_window INT, updated_at TEXT);
tail_state(path TEXT PRIMARY KEY, byte_offset INT, size INT, mtime INT, head_sha TEXT);
meta(key TEXT PRIMARY KEY, value TEXT);    -- schema_rev, install ids, counters
```
- Sessions upsert policy: COALESCE-based — never overwrite non-null with null (disler PI pattern); totals are recomputed incrementally on event insert inside the same transaction.
- Migrations: additive only — `PRAGMA table_info` check → `ALTER TABLE ADD COLUMN`; `meta.schema_rev` records the level; no migration framework.
- Retention: none by default (history is the product); `ARGUS_RETENTION_DAYS` env + "Prune now" maintenance endpoint delete events older than N days but keep session rollup rows forever.

### 5.2 Write path
Single writer: ALL inserts go through one serialized writer queue in the server process (SQLite single-writer reality; WAL lets reads proceed). Ingest handler validates (Zod), normalizes, enqueues; queue flushes in transactions of ≤200 events or 50ms. Backpressure: if queue >10k events, ingest returns 503 with `Retry-After: 1` (emitters drop-and-continue by design; tailer pauses and resumes — it can always catch up later from files).

### 5.3 Idempotency & dedup identity
- Push events: `UNIQUE(source, session_id, seq)` → `INSERT OR IGNORE`; replays and retries are no-ops. `event_id` UNIQUE as second guard.
- Tail events get deterministic `event_id = sha1(source ∥ session_id ∥ file_line_uuid-or-offset)` → re-scans never duplicate.
- Push/tail OVERLAP (same logical moment seen twice) is deduplicated where a shared key exists: assistant messages by (session_id, message uuid/responseId), tool ends by (session_id, call_id) — the tail copy ENRICHES the push row (fills usage columns) instead of inserting, via UPSERT on those keys held in a side index table. Where no shared key exists, both rows stay (kinds differ; UI groups by call_id/turn anyway). This is the declared accuracy boundary for v1: counts (events) may double-list some moments across paths in edge cases, but tokens/cost are computed ONLY from enrichment-deduped rows, so money/usage figures never double-count.

---

## 6. Derived state

### 6.1 Session status machine (exact)
States: `needs_you | working | idle | done | error`. Inputs: events, CC registry liveness, PI heartbeat. Evaluated on every event insert + 5s timer sweep.
- → needs_you: permission_request with no matching permission_decision/tool_end for the same call_id yet; OR notification with notification_type ∈ {permission_prompt, idle_prompt, elicitation_dialog}; (tail-only fallback) last entry is an assistant tool_use with no tool_result for ≥5s → needs_you (inferred=true, shown with an "inferred" tick).
- → working: any event in the last 60s and not needs_you.
- → idle: alive (registry pid fresh <10s / heartbeat fresh <60s) but no events for >60s; ALSO any session whose last kind ∈ {stop, turn_end} and silence >60s.
- → done: session_end/agent_end seen; OR liveness source gone AND silence >5min.
- → error: tool_end(status=error) burst (≥3 in 60s) or terminal API-error event; error is sticky until any later successful event.
- Priority on ties: needs_you > error > working > idle > done. `attention_since` records entry into needs_you (fleet sorts by it; oldest wait first).

### 6.2 Context gauge
`context_used = input + cache_read + cache_write of the LATEST assistant usage in the session` (per claude-hud derivation); `context_window` from model map (model_pricing.context_window; `[1m]` model-id suffix → 1,000,000; default 200,000; PI: window from its model registry when the extension reports it, else map). Thresholds: amber ≥80%, red ≥90%. Compactions reset the curve and are annotated.

### 6.3 Rollups
Per-session totals maintained incrementally; daily/source_app/model aggregates computed by indexed queries (no materialized views in v1; targets in §13 make this fine at local scale).

---

## 7. Cost engine

- PI: trust `usage.cost.total` from the runtime (cost_source=reported). CC: compute from usage tokens × `model_pricing` (cost_source=computed). Pricing table seeded from a vendored LiteLLM-derived snapshot with per-cache-class rates; editable in the UI (Settings → Pricing); every edit bumps `updated_at` and recomputation is on-demand (button), never silent.
- Cache classes priced separately (cache_read ≈ 10x cheaper than input; cache_write at its own rate). Any UI total displays the 4-way split on hover.
- 5h-block math: blocks are 5-hour windows floored to the start of the hour of first activity, matching ccusage's published semantics; implementation carries a parity fixture test — same JSONL corpus run through ccusage CLI and Argus must agree within $0.01 (test is part of CI/`verify.bat`, with the fixture vendored).
- Subscription reality: figures for subscription-billed usage are labeled "hypothetical API cost" in the UI (reddit accuracy-skepticism finding) — wording, not a different number.

---

## 8. API surface (all JSON; all GET endpoints are the in-harness agent API too)

```
POST /api/ingest/cc      hook/shim envelope-or-raw-hook-stdin (server wraps raw)
POST /api/ingest/pi      extension batch: { events: [envelope, …] }
POST /api/ingest         canonical envelope(s) — generic/demo/third-agent path
GET  /api/stream         SSE: named events (event: argus.event / argus.session / argus.hello),
                         id = events.rowid; supports Last-Event-ID and ?since=<rowid> resume;
                         heartbeat comment every 15s; X-Accel-Buffering: no
GET  /api/snapshot       fleet bootstrap: sessions (active + recent N), counts, today rollups, max rowid
GET  /api/sessions?status=&source=&app=&q=&limit=&before=
GET  /api/sessions/:id   header + totals + agents tree + tasks
GET  /api/sessions/:id/events?kinds=&limit=&before_id=   (paged timeline)
GET  /api/usage?from=&to=&group=day|model|app|session     (usage tabs)
GET  /api/blocks         current 5h block: spend, burn rate $/h, projected, resets_at
GET  /api/pricing        + PUT /api/pricing/:pattern (auth-gated when token enabled)
GET  /api/filters        distinct apps/sessions/kinds for filter chips
GET  /healthz            { ok, db, tailer: {watched, lagMs}, ingest: {lastCcAt, lastPiAt}, version }
POST /api/admin/prune    ?days= (auth-gated)
```
- Auth: if `ARGUS_TOKEN` env set, ALL non-healthz endpoints require header `X-Argus-Token` (SSE accepts `?token=` because EventSource cannot set headers; documented as the one query-param exception). Default (loopback-only publish): token off.
- CORS: same-origin only by default (UI is served by the same process); `ARGUS_CORS_ORIGIN` env to widen deliberately.

---

## 9. UI

### 9.1 Information architecture
Left icon rail (Fleet / Live Tail / Usage / Status / Settings) → center content → right detail drawer (Session detail opens as route, not modal). Keyboard-first: `cmdk` palette (`/` focus search, `g f` fleet, `g l` live, `?` keymap overlay).

### 9.2 Views
- FLEET (landing): top 4-up stat header (Active now / Needs you / Cost today / Tokens today) with shimmer-on-hover; below, sessions as cards grouped NEEDS YOU → WORKING → IDLE → recent DONE (collapsible "… N more"). Card anatomy: 4px status strip (left, pulses while working) · LiveDot (ping animation, running-blue) · source badge (CC=ember, PI=violet) · source_app + session8 in mono · model chip · current tool line in mono with blinking cursor when live · context fuel gauge (thin bar, amber/red thresholds) · cost-this-session · time-in-state · "copy resume command" (`claude --resume <id>` / `pi` equivalent) on hover. needs_you cards: amber edge glow + sort-to-top by attention_since; inferred needs_you shows a hollow (vs solid) amber dot.
- LIVE TAIL: LivePulseChart strip (canvas, 60 buckets, ranges 1m/3m/5m/10m, bars colored by dominant session, glow scaled by bucket intensity, emoji combo chips on bars) above a virtualized event stream (tanstack-virtual). Row anatomy: dual identity stripes (3px app-color + 1.5px session-color, deterministic hash palettes) · kind emoji + tool emoji combos (`🔧💻×3`) · name/summary line (per-kind extractors: Bash→command head, Edit→basename, Task→subagent_type: description, prompt→italic excerpt) · model badge · token/cost chips when present · expandable raw payload with copy. Filter chips: source/app/session/kind + free text; stick-to-bottom with override button; toast on first event from a new source_app.
- SESSION DETAIL: header (status, app, cwd, branch, model history, context gauge, totals incl. 4-way token split + cost w/ provenance tag) + tabs:
  - Transcript: conversation-first rendering (Laminar lesson) of user_prompt/assistant_message/tool pairs, collapsed tool payloads inline.
  - Timeline: waterfall of tool spans (start→end durations), permission-wait segments rendered as their own amber lane (request→decision delta), turn boundaries ticked.
  - Tree: agent hierarchy (main → subagents via agent_id/parent_agent_id) using vendored agent-prism TreeView, node chips = status/tokens/cost/duration.
  - Context: context_pct over time with compaction markers.
- USAGE: opcode-structure — 4-up stats (Total cost / Sessions / Tokens / Avg per session), date-range chips (Today/7d/30d/All), tabs Overview / By model / By app / By session / Timeline; plus the 5h-block card: current block spend, $/h burn, projected end-of-block, resets-at countdown.
- STATUS: ingest health per path (last CC hook, last PI batch, tailer lag, watched-file count), DB size, schema_rev, pricing table staleness, install state of integrations (detected via meta + last-seen), links to install docs.

### 9.3 Design language (tokens)
- Surfaces: OKLCH charcoal ladder, hue 265: bg `oklch(0.145 0.006 265)` → surface `0.175` → elevated `0.205` → hover `0.225`; borders `0.275` / `0.355`. Never pure black; depth via ladder + shadow.
- Brand: ONE duotone gradient, ember→violet (`#D97757` → `#8B5CF6`, 135deg) — the story is CC's clay and PI's violet fused. Used ONLY for: wordmark (gradient-clipped "ARGUS" + eye glyph), primary CTA, focus rings, one glow shadow (`0 8px 32px -8px` brand at 30%). Everything else monochrome; secondary buttons are white-on-dark (opcode inversion).
- Status colors (never brand): working blue `oklch(0.72 0.155 245)` · success/done teal `oklch(0.755 0.165 168)` · needs_you amber `oklch(0.80 0.16 75)` · error red `oklch(0.637 0.237 25)`; each with a 14%-alpha `-soft` chip tint.
- Type: Geist (UI; ss01, cv11, tracking −0.005em body / −0.028em headings) + Geist Mono (ALL machine data: ids, tools, paths, tokens, costs). Bundled locally (OFL); zero external font fetches. 13–14px base, dense.
- Liveness theater: LiveDot ping · 4px StatusStrip pulse · blinking cursor after live tool name · ◐◓◑◒ steps(4) working spinner · shimmer sweep on stat cards · scanline/neon-grid texture ONLY on empty states. Motion 150–300ms ease-out; ping/pulse reserved for genuinely-live elements; `prefers-reduced-motion` honored.
- Theme system: CSS custom properties (~24 vars) — dark only in v1, but tokens make themes possible later.

---

## 10. Docker & ops

### 10.1 Compose topology (`docker-compose.yml`)
- Service `argus`: image built from `Dockerfile` (multi-stage: bun build UI → bun runtime, non-root user); `ports: ["127.0.0.1:27487:27487"]`; `restart: unless-stopped`; healthcheck `CMD wget -qO- http://127.0.0.1:27487/healthz || exit 1` (interval 30s, start_period 10s); volumes: `argus-data:/data`, `${ARGUS_CLAUDE_DIR}:/host/claude:ro`, `${ARGUS_PI_DIR}:/host/pi:ro`. `.env` ships with this machine's values (`C:/Users/Tony Baloney/.claude`, `C:/Users/Tony Baloney/.pi/agent`) — forward slashes, quoted (space in path).
- `docker-compose.dev.yml`: bind-mounts source, runs `bun --watch` server + Vite dev server (5173 proxied), for development only.

### 10.2 Batch files (house convention: @echo off, setlocal, pushd "%~dp0", numbered steps, errorlevel gates, escaped parens, choice for destructive)
- `start.bat` — [1/4] docker up check → [2/4] `docker compose build` → [3/4] `docker compose up -d` → [4/4] poll `/healthz` (≤30s) then `start http://127.0.0.1:27487` + `docker compose ps` table. Idempotent.
- `stop.bat` — `docker compose down` (volumes kept).
- `logs.bat` — `docker compose logs -f --tail 200`.
- `dev.bat` — compose dev stack, foreground.
- `status.bat` — compose ps + curl /healthz pretty-print.
- `clean.bat` — rebuildables only, NO confirm: `docker compose down --rmi local` (image; volume kept).
- `teardown.bat` — `choice /C YN` confirm → `docker compose down -v --rmi all` (DESTROYS event history; says so).
- `seed-demo.bat` — POSTs a scripted demo fleet (3 sessions × ~80 events incl. a needs_you permission card, a subagent tree, cost data) to `/api/ingest` so the deck is visually verifiable with zero integrations.
- `install-cc-hooks.bat` / `uninstall-cc-hooks.bat`, `install-pi-extension.bat` / `uninstall-pi-extension.bat` — §3.1/§3.2 installers (host-side node; backup + diff + confirm). These are USER actions; nothing in start.bat touches agent configs.
- `verify.bat` — runs the test suite (unit + ccusage parity fixture + a headless smoke: compose up ephemeral, seed, assert /api/snapshot shape).

### 10.3 Runtime config (env)
`ARGUS_PORT` (27487) · `ARGUS_TOKEN` (off) · `ARGUS_CLAUDE_DIR` / `ARGUS_PI_DIR` (mount sources) · `ARGUS_TAIL_WINDOW_DAYS` (30) · `ARGUS_RETENTION_DAYS` (off) · `ARGUS_REDACT_CONTENT` (0) · `ARGUS_DEMO` (0; enables /api/ingest demo acceptance marker).

---

## 11. Security & privacy

- 11.1 Exposure: published on loopback only by default; no account system; optional shared token (§8). Remote access pattern is documented as SSH tunnel / tailscale — never a 0.0.0.0 publish default.
- 11.2 Zero egress: the image makes NO outbound network calls at runtime (pricing vendored, fonts bundled, no telemetry, no update checks). This claim is part of `verify.bat` (egress smoke: container runs with network egress blocked except the published port; all features pass).
- 11.3 Content policy: full local capture ON by default (single-dev machine, loopback): prompts, tool args/results stored with byte caps — text fields ≤32,000 bytes, args ≤16,000, results ≤32,000, batch request ≤4MB (disler's truncateToBytes pattern, `…[truncated N bytes]` suffix). `ARGUS_REDACT_CONTENT=1` switches ingest to metadata-only (drops prompt/content/args bodies, keeps names/counts/hashes). PI boot snapshots store names+sha256 only (never skill/prompt bodies) regardless of flag.
- 11.4 No token burn: Argus never calls an LLM. (AI summaries are Phase 2, opt-in, cached, and clearly costed.)
- 11.5 Secrets hygiene: ingest scrubber masks values of keys matching `/token|secret|password|api[-_]?key|authorization/i` in payloads at write time (replacement `***`), counted in meta. Best-effort, documented as such.

---

## 12. Failure modes & recovery (each with mechanism, not hope)

- 12.1 Collector down: CC shim/extension swallow errors instantly (≤2s aborts), agents unaffected; PUSH gap is closed later by the TAILER (files are the durable log) — gap-fill is automatic, not manual.
- 12.2 Torn/partial JSONL tails: skip + count (`parser_malformed_lines`), re-attempt next poll from same offset.
- 12.3 Schema drift (CC/PI update): unknown line types → `custom` kind (visible, not lost); per-row `version` + `data_version` recorded; Status view surfaces "unknown event types seen" counter as the upgrade signal. Parsers are versioned, additive.
- 12.4 Event storms: ingest backpressure 503 (§5.2); UI caps live buffer at 1,000 rows (older virtualized out / fetched on scroll); pulse chart buckets are O(60) regardless of rate.
- 12.5 Duplicate delivery (retries, replays, re-scans): idempotency identities (§5.3) make ingest at-least-once-safe; money figures computed only from deduped/enriched rows.
- 12.6 Clock skew between emitters: ordering uses server rowid (arrival) for the stream and `ts` for display; sessions' `last_event_at` uses max(received_at) — skewed emitter clocks cannot wedge status derivation.
- 12.7 DB corruption/loss: WAL + daily `VACUUM INTO /data/backup/argus-<date>.db` (keep 7); teardown.bat is the only intentional destroyer and says so.
- 12.8 Tailer cold start on huge history: initial scan window-limited (30d default); backfill beyond window is an explicit maintenance action with progress reporting.
- 12.9 Windows path/quoting class: installer-written hook commands are fully quoted; compose mounts use quoted forward-slash paths; the shim takes no argv (stdin only) precisely to avoid argv quoting bugs.
- 12.10 IPv6/localhost class: all emitters hardcode 127.0.0.1; server binds 0.0.0.0 in-container; documented in every integration file header.

---

## 13. Performance budgets (local scale, enforced by tests where marked)

- Hook shim wall time ≤500ms p95 (async, so CC never waits) — measured in verify.bat [test].
- Extension overhead per event ≤1ms amortized (batching); batch flush ≤500ms cadence.
- Ingest sustained ≥2,000 events/s on dev hardware [test, fixture replay].
- SSE fan-out: ≤16 concurrent clients (local reality), event broadcast latency ≤50ms after commit.
- UI: 60fps scroll on 10k-row session via virtualization; initial Fleet paint ≤1s from /api/snapshot [test: Playwright budget].
- Tailer poll cycle ≤400ms nominal; lag surfaced at /healthz (`tailer.lagMs`).
- DB: events table at 1M rows must keep Fleet/Usage queries <100ms (indexes above) [test, synthetic 1M fixture].

---

## 14. Phasing

- V1 (this design, build now): capture plane (3 paths) + envelope/store + status machine + cost engine + SSE + Fleet/Live Tail/Session(Transcript+Timeline+Tree+Context)/Usage/Status + Docker + batch set + seed-demo + verify suite.
- Phase 2 (explicitly deferred, design seeds exist): D-A HITL respond-back (POST /api/respond → blocked-hook reply; disler prior art) · D-B OTLP ingest (claude-code-otel configs saved) · D-C statusline tee (rate-limit gauges; claude-hud coexistence) · D-D context attribution 7-category (claude-devtools port) · D-E session replay/export HTML · D-F desktop/web-push alerting on needs_you/error/burn · D-G multi-machine aggregation · D-H PI RPC control plane (steer/abort/fork) · D-I personality layer (per-agent avatar/mood; tasteful, off by default) · D-J retention/pruning UI · D-K AI one-line summaries (opt-in, cached, Haiku-class).

## 15. Known gaps & accepted risks (grill seeds; honest list)

- K1: Hook-event coverage is version-dependent (14 today; doc shows 29 on newer builds) — installer is conservative; custom-kind passthrough means unknown events are stored but unlabeled until a parser rev.
- K2: Tail-only deployments cannot see permission-wait directly; the 5s-inferred needs_you heuristic has false positives (long-running tools) — mitigated by the "inferred" visual tick and by recommending the hooks installer.
- K3: Cross-path dedup (§5.3) guarantees money-figure integrity but allows occasional double-listing of the same MOMENT as two event rows (push + tail) when no shared key exists — accepted for v1, listed in docs.
- K4: CC pricing is computed (no costUSD in transcripts) — correctness depends on the pricing table; mitigations: ccusage parity fixture, provenance labels, editable table.
- K5: PI `seq` exists only via our extension; PI tail rows have seq=null and rely on event_id determinism — fine for idempotency, but PI push+tail enrichment matching uses responseId/message-id which PI could change across versions (data_version armor applies).
- K6: status machine timer sweep is 5s — needs_you detection latency up to ~5s in hook mode; acceptable vs the 20-min silent waits it eliminates.
- K7: Single-container design means tailer + ingest + SSE share one process; a tailer bug could affect ingest — mitigated by module isolation + watchdog (tailer crash → logged + restarted internally, ingest unaffected) [mechanism: tailer runs on its own error-bounded interval loop, not in request path].
