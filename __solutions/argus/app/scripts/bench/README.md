# §13 bench tier

Opt-in performance harnesses (`verify.bat --bench`). These are **bench-hardware-gated**
and **NOT smoke-blocking** — the smoke tier (`verify.bat` with no args) never runs them.
Numbers below are illustrative of the targets, not pinned thresholds (real numbers
depend on the box). Be honest: a target is "passed" only when the harness actually ran.

## Implemented

| §13 item | target | harness | status |
| --- | --- | --- | --- |
| ingest throughput | ≥ 2000 ev/s | `ingest-rate.mjs` | **implemented + run — REPORT-ONLY.** Posts `BENCH_N` (default 20000) events in 1000-event batches to `/api/ingest`, sums `accepted`, divides by wall-clock. Needs a live server with `ARGUS_DEMO=1` (the generic ingest route is demo-gated). `verify.bat --bench` brings up its own ephemeral compose on a **fresh volume** (`down -v` first — see below). **Observed on this box (fresh DB): ~1300–1450 ev/s — BELOW the 2000 target.** This is a real number on this hardware through the synchronous self-elect write path; it is NOT faked up to pass. The harness exits 0 and prints PASS/BELOW (set `BENCH_STRICT=1` to make below-target a hard failure). See "Observed reality" below. |
| Fleet first-paint | ≤ 1 s | `bun run test:e2e` | **implemented elsewhere** — the Playwright e2e already measures and logs `fleet first paint: Nms` (boots the real server against empty temp dirs, ~110 ms observed). `verify.bat --bench` prints a pointer to it rather than re-running Playwright. |

### Observed reality (be honest)
- **Fresh empty DB, single run: ~1300–1450 ev/s** (native bun and Docker both land here on this box) — below the §13 ≥2000 target.
- **Throughput degrades sharply across repeated runs against a persistent volume** (e.g. 1335 → 330 → 207 ev/s over three back-to-back 20k runs): the server flushes 200-row transactions **synchronously** inline before the ingest response, so per-transaction WAL-append/fsync cost grows with DB size. This is why `verify.bat --bench` does `docker compose down -v` first — measure on a fresh DB.
- The bench payload is `{}`, so `natKeyOf()` returns null and every event takes the **cheap self-elect path** (a single indexed `UPDATE … WHERE id=?` + `msg_index` upsert) — i.e. this is the *fast* path, not the re-election path. The ~1400 ev/s ceiling is the synchronous insert+self-elect+onFlush(derive/SSE) cost, not election overlap.
- **Conclusion:** on this hardware ARGUS sustains ~1.4k ev/s, not 2k. To actually clear 2000 ev/s the synchronous-inline-flush-before-response design would need to change (e.g. ack on queue-admission and flush async, larger `maxBatch`, or `PRAGMA wal_autocheckpoint`/`synchronous=NORMAL` tuning) — a perf change out of scope for the verify-suite task. Flagged here so the number is not silently massaged.

### Running ingest-rate standalone
```
# server must be up with ARGUS_DEMO=1
ARGUS_URL=http://127.0.0.1:27487 BENCH_N=20000 node scripts/bench/ingest-rate.mjs
```

## Documented (harnesses to fill when bench numbers are needed)

These three §13 items are **not implemented** here — they are opt-in, hardware-gated,
and do not block the smoke tier. Honest stubs of what each would need:

| §13 item | target | what the harness needs |
| --- | --- | --- |
| SSE delivery latency | ≤ 50 ms | open a `GET /api/stream` client, ingest one event, measure the wall time from ingest-accept to the event frame arriving on the stream (p50/p95 over N events). The hub flush-timer cadence (see `src/sse.ts`) sets the floor; report against a warm server. |
| 1M-row query | < 100 ms | seed ~1e6 `events` rows (e.g. loop `ingest-rate.mjs` with `BENCH_N=1000000` against a demo server, or bulk-insert via a seed script), then time the hot read paths (`/api/snapshot`, `/api/sessions?...`) — and confirm the elected-row indices (`idx_events_elected_*`) are used (`EXPLAIN QUERY PLAN`). |
| cc-shim p95 | ≤ 500 ms | drive the cc-shim collector path (`integrations/`) under load and measure per-call latency p95; `test/shim.test.ts` characterizes the collector-down non-blocking behavior but does not time p95 under load. |

When a number is needed, implement the harness, run it on the target hardware, and
record the real figure — do not assert a bench passed without running it.
