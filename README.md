# ARGUS — Core Engine

ARGUS is a headless observability server for local Claude Code and PI agents. It provides a canonical event envelope, SQLite storage with money-election (§5.3), a total session status machine, a cost/5 h-block engine, and an authority-gated REST + SSE API. The design is externally audited; the full spec lives at [../design/DESIGN.md](../design/DESIGN.md) (v2).

## Quickstart

```sh
bun install          # install deps
bun test             # 120 tests — the §-contract fixture set
bun run typecheck    # tsc --noEmit, zero errors
bun run dev          # server on 127.0.0.1:27487 (hot-reload)
ARGUS_URL=http://127.0.0.1:27487 bun run seed  # demo fleet
curl http://127.0.0.1:27487/api/snapshot        # fleet snapshot
```

## API (§8)

| Method | Path | Auth class | Purpose |
|--------|------|------------|---------|
| POST | `/api/ingest/cc` | ingest | Ingest raw CC hook payloads or pre-shaped envelopes |
| POST | `/api/ingest/pi` | ingest | Ingest PI agent envelopes (ingest_path defaults to "ext") |
| POST | `/api/ingest` | generic | Generic ingest (demo-mode only) |
| GET | `/api/stream` | read | SSE stream of events + session deltas (token via header or `?token=`) |
| GET | `/api/snapshot` | read | Fleet summary: sessions, status counts, today's cost, open gaps |
| GET | `/api/sessions` | read | Session list with optional filters (status, source, app, q, before) |
| GET | `/api/sessions/:id` | read | Single session detail with agents, tasks, gaps |
| GET | `/api/sessions/:id/events` | read | Paginated event log for a session |
| GET | `/api/usage` | read | Aggregated cost + token totals (group by day/model/app/session) |
| GET | `/api/blocks` | read | Current 5 h cost block + today's block breakdown |
| GET | `/api/pricing` | read | All model pricing rows |
| PUT | `/api/pricing/:pattern` | mutate | Upsert a pricing row (requires admin token) |
| GET | `/api/filters` | read | Distinct apps, sessions, kinds seen in the event store |
| GET | `/api/status` | read | Runtime counters, unpriced models, open gaps, DB stats, writer depth |
| GET | `/healthz` | health | Liveness probe — 200 ok / 503 if DB is dead |
| POST | `/api/admin/prune` | mutate | Hard-delete events older than `?days=N` + WAL checkpoint |

Auth classes: **health** = always open; **ingest** = `x-argus-ingest-token` or admin token; **read** = admin token (or open when `ARGUS_TOKEN` is unset); **mutate** = admin token required; **generic** = ingest token + `ARGUS_DEMO=1`. Token-off (`ARGUS_TOKEN` unset) = read is open, mutations are disabled. See §0/§8.1 of the design for the full perimeter-trust model.

## Environment Variables

| Variable | Default | Meaning |
|----------|---------|---------|
| `ARGUS_PORT` | `27487` | TCP port the server binds on |
| `ARGUS_TOKEN` | _(unset)_ | Admin token; unset = mutation-disabled, reads open |
| `ARGUS_INGEST_TOKEN` | _(unset)_ | Separate ingest-only token (falls back to admin token) |
| `ARGUS_DB` | `argus.db` | SQLite database file path |
| `ARGUS_TAIL_WINDOW_DAYS` | `30` | How many days back the log tailer scans on start |
| `ARGUS_MAX_WATCHED` | `2000` | Max concurrently-watched log files |
| `ARGUS_MAX_LINE_BYTES` | `8388608` | Max JSONL line size the tailer will parse (bytes) |
| `ARGUS_RETENTION_DAYS` | _(unset)_ | Auto-prune events older than N days; unset = keep forever |
| `ARGUS_REDACT_CONTENT` | `false` | Scrub prompt/content fields before storage |
| `ARGUS_COUNT_UNKEYED` | `false` | Count usage rows without a session key (§7 reserved) |
| `ARGUS_DEMO` | `false` | Enable generic ingest endpoint |
| `ARGUS_CLAUDE_DIR` | _(unset)_ | Override `~/.claude` directory for the log tailer |
| `ARGUS_PI_DIR` | _(unset)_ | Override PI agent log directory |
| `ARGUS_CORS_ORIGIN` | _(unset)_ | Set `Access-Control-Allow-Origin`; unset = no CORS headers |

## Architecture

```
  Hook / PI agent / Tailer
         │
         ▼
   [ingest route]  ── size-cap check (§11.3) ─►  413 / 503
         │
         ▼
   [pipeline]  ← EnvelopeSchema parse, kind-gate, cost-stamp, cap-payload
         │
         ▼
   [Writer]  ← async queue, 20 ms flush window, backpressure
         │ onFlush
         ├──► [DB]  ← insertEventRaw → events table (elected flag, §5.3)
         │
         ├──► [Derive]  ← session/agent/task status machine, money-election
         │
         └──► [SseHub]  ← fan-out: event rows + SessionDelta to live clients
```

## Status

Plan 1 of 4 complete (core engine). Plan 2 = capture plane (parsers / tailer / shim / extension / installers). Plan 3 = web UI. Plan 4 = Docker / ops / verify suite.

This codebase was built task-by-task with two-stage design review. The test suite is the §-contract fixture set (120 tests across 20 files). Trust model: §0 and §8.1 of the design (perimeter trust, token-off = mutation-disabled).
