# ARGUS — Core Engine

ARGUS is a headless observability server for local Claude Code and PI agents. It provides a canonical event envelope, SQLite storage with money-election (§5.3), a total session status machine, a cost/5 h-block engine, and an authority-gated REST + SSE API. The design is externally audited; the full spec lives at [../design/DESIGN.md](../design/DESIGN.md) (v2).

## Quickstart

```sh
bun install          # install deps
bun test             # 123 tests — the §-contract fixture set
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
| `ARGUS_RETENTION_DAYS` | _(unset)_ | Auto-prune events older than N days; unset = keep forever *(Plan 4 — not yet active; manual `POST /api/admin/prune` works today)* |
| `ARGUS_REDACT_CONTENT` | `false` | Scrub prompt/content fields before storage |
| `ARGUS_COUNT_UNKEYED` | `false` | Count usage rows without a session key (§7 reserved) |
| `ARGUS_DEMO` | `false` | Enable generic ingest endpoint |
| `ARGUS_CLAUDE_DIR` | _(auto)_ | CC log root; defaults to `~/.claude` when present. Set to override (or point at a fixture dir) |
| `ARGUS_PI_DIR` | _(auto)_ | PI agent log root; defaults to `~/.pi/agent` when present. Set to override |
| `ARGUS_CORS_ORIGIN` | _(unset)_ | Set `Access-Control-Allow-Origin`; unset = no CORS headers |

**Zero-config tailer:** on boot the server watches `~/.claude` and `~/.pi/agent` whenever they exist — no env needed. `ARGUS_CLAUDE_DIR` / `ARGUS_PI_DIR` override each root independently (e.g. to point at a fixture dir, or to disable one side by pointing it elsewhere). If neither root is present the server runs in core-only mode and `/api/status`'s `tailer` block reports zeros. The tailer opens transcripts **read-only** (`openSync(path, "r")` / `readFileSync`) — it never writes into the observed directories.

## Architecture

```
  CC hook / PI agent / Tailer
         │
         ▼
   [ingest route]  ── batch size cap (§11.3) → 413
         │            raw CC hook wrap (§4.3) · CC cost-stamp (§7, cc route only)
         ▼
   [pipeline]  ── EnvelopeSchema parse · ts normalize · scrub → payload caps
         │
         ▼
   [Writer]  ── serialized queue, 20 ms flush window, backpressure → 503
         │   ONE txn per flush: insert → msg_index → money-election (§5.3)
         │ onFlush (committed rowids)
         ├──► [Derive]  ── status machine + elected-only rollups, session_version bump
         │
         └──► [SseHub]  ── argus.event rows + full-session-row argus.session frames
```

## Integrations

ARGUS captures from local agents two ways: the **zero-config tailer** (above — reads transcripts off disk, nothing to install) and **live push** via a CC hook shim + a PI extension. Push is lower-latency and carries hook-only signals (permission prompts, notifications) the transcript never persists.

**CC hook shim** — registers `argus-cc-shim.mjs` against the CC hook events:

```sh
node integrations/cc/install-cc-hooks.mjs       # writes the shim into ~/.claude settings
node integrations/cc/uninstall-cc-hooks.mjs      # removes it
```

**PI extension** — installs the ARGUS extension into the PI agent:

```sh
node integrations/pi/install-pi-extension.mjs
node integrations/pi/uninstall-pi-extension.mjs
```

Uninstall is lifecycle-aware: removing the PI extension **takes effect on the next PI session** (a running session keeps the already-loaded extension until it restarts).

**G3 — observability never harms the observed.** The shim **always exits 0** (a dead/slow/unreachable ARGUS can never block, fail, or slow a CC hook), and the PI extension is **contained** (its faults stay inside the extension sandbox and never propagate to the agent). The tailer is strictly read-only. Capturing ARGUS can degrade ARGUS's own view; it cannot degrade the agent being watched.

## Status

Plan 2 of 4 complete (capture plane). Plan 1 = core engine (shipped). Plan 2 = parsers / tailer / shim / extension / installers + the boot wiring that assembles them into the running server. Plan 3 = web UI. Plan 4 = Docker / ops / verify suite.

This codebase was built task-by-task with two-stage design review. The test suite is the §-contract fixture set (192 tests across 35 files). Trust model: §0 and §8.1 of the design (perimeter trust, token-off = mutation-disabled).
