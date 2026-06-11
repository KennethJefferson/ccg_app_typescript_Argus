# ARGUS — Operator Runbook (§10)

How to deploy, run, verify, and maintain ARGUS as a container on your machine. For the
HTTP API, environment-variable reference, and the dev loop (`bun run dev`), see
[README.md](README.md). For the UI build/serve contract see [web/README.md](web/README.md).
The normative spec is [../design/DESIGN.md](../design/DESIGN.md) §10 (Docker & ops); its
**Appendix B item 18** records the ops-build clarifications and accepted deferrals.

ARGUS ships as a single non-root container that serves the API + the built React deck on
`127.0.0.1:27487`, tails your `~/.claude` and `~/.pi/agent` **read-only**, and persists its
SQLite DB + daily backups to a Docker volume. It makes **zero outbound network calls** at
runtime (pricing is vendored, fonts are bundled, no telemetry — §11.2).

---

## Prerequisites

- **Docker Desktop** (WSL2 backend on Windows). `docker` and `docker compose` (v2 — a space,
  not `docker-compose`) must work from a terminal.
- The host machine must be the one running Claude Code / PI (ARGUS observes local logs).
- For `seed-demo.bat`, `verify.bat`, and standalone bench runs you also need **bun** on the
  host (this dev box has it). The container itself bundles its own bun — the host bun is only
  for the helper scripts that talk to the published port.

---

## First run

```bat
copy .env.example .env
```

Then edit `.env` and set the two host paths to YOUR account (forward slashes on Windows; quote
if the path contains spaces):

```
ARGUS_CLAUDE_DIR=C:/Users/<you>/.claude
ARGUS_PI_DIR=C:/Users/<you>/.pi/agent
```

Start it:

```bat
start.bat
```

`start.bat` builds the image (first run only), brings the compose stack up, waits for the
healthcheck, and prints the URL. Open **http://127.0.0.1:27487/** — the deck renders live
once the first-boot scan has ingested some history.

> **First-boot patience on a heavily-used install.** ARGUS backfills your existing logs on
> first start. The HTTP server stays responsive during the scan (the tailer yields between
> file batches — Appendix B item 15), but a very large `~/.claude` (e.g. 1.5 GB / thousands of
> files) can take a couple of minutes to fully populate, and the compose healthcheck is graced
> with a `start_period: 120s` to match. If you want a faster, lighter first boot, set
> `ARGUS_TAIL_WINDOW_DAYS=7` and/or a smaller `ARGUS_MAX_WATCHED` in `.env` (shrinks the
> candidate set with little capture loss). The scan never blocks correctness or loses data —
> file offsets advance only on accepted ingest.

To see a populated deck without any real history, seed a demo fleet (see `seed-demo.bat` below).

---

## Batch-file reference (§10.2)

All batch files live next to `Dockerfile`/`docker-compose.yml` and run from their own
directory (you can double-click or run them from any cwd). **Destructive** ones prompt first.

| File | What it does | Destructive? |
|------|--------------|--------------|
| `start.bat` | Build (if needed) + `docker compose up -d` + wait healthy + print URL. Does **not** seed. | no |
| `stop.bat` | `docker compose stop` — pauses the container, keeps everything. | no |
| `logs.bat` | Tail the container logs (`docker compose logs -f`). | no |
| `status.bat` | Show compose service state + a `/healthz` probe. | no |
| `dev.bat` | Bring up the **dev** compose overlay (`docker-compose.dev.yml`): source bind-mount + `bun --watch` hot-reload + `ARGUS_DEMO=1`. For iterating on the server in-container. | no |
| `seed-demo.bat` | Post a demo fleet to the running server (needs `ARGUS_DEMO=1` on the server — use `dev.bat`, or set `ARGUS_DEMO=1` in `.env` then `start.bat`). | no |
| `clean.bat` | `docker compose down --rmi local` — removes the container + image, **keeps** the `argus-data` volume (your captured history survives). | image only |
| `teardown.bat` | `docker compose down -v --rmi all` — removes the container, images, **and the `argus-data` volume**. Prompts `Y/N`; answer N to abort. **This destroys all captured history.** | **YES — destroys data** |
| `install-cc-hooks.bat` | Install the ARGUS Claude Code hooks (modifies your `~/.claude/settings.json`; CAS-safe + reversible). Passes through `--force` / `--http` / `--port N`. | edits CC config |
| `uninstall-cc-hooks.bat` | Remove the ARGUS CC hooks by marker. | edits CC config |
| `install-pi-extension.bat` | Copy the ARGUS PI extension into your PI extensions dir (takes effect next PI session). | edits PI config |
| `uninstall-pi-extension.bat` | Remove the ARGUS PI extension. | edits PI config |

Stop vs clean vs teardown, at a glance:
- **`stop.bat`** — temporary pause; `start.bat` resumes instantly, nothing lost.
- **`clean.bat`** — reclaim the image (e.g. to rebuild); history volume preserved.
- **`teardown.bat`** — full removal **including history**; gated behind a Y/N prompt.

---

## Environment (§10.3)

Edit `.env` (created from `.env.example`). The full env reference is in
[README.md](README.md#environment-variables); the ops-relevant additions:

| Variable | Default | Meaning |
|----------|---------|---------|
| `ARGUS_CLAUDE_DIR` | _(host path in `.env`)_ | Host `~/.claude`, mounted **read-only** at `/host/claude`. |
| `ARGUS_PI_DIR` | _(host path in `.env`)_ | Host `~/.pi/agent`, mounted **read-only** at `/host/pi`. |
| `ARGUS_DEMO` | `0` | `1` enables the generic `/api/ingest` route so `seed-demo.bat` works. |
| `ARGUS_TAIL_WINDOW_DAYS` | `30` | Days back the first-boot scan considers. Lower = faster cold start. |
| `ARGUS_MAX_WATCHED` | `2000` | Max concurrently-watched log files. Lower = lighter cold start. |
| `ARGUS_BACKUP_KEEP` | `7` | How many daily DB backups to retain (rotated oldest-first). |
| `ARGUS_DISK_SOFT_LIMIT` | _(unset = off)_ | Bytes; when set, `/api/status` reports `disk.projected_days` to the soft limit. |
| `ARGUS_TOKEN` / `ARGUS_INGEST_TOKEN` | _(unset)_ | Leave unset for the default loopback deck (reads open, mutations off). Set both for an SSH-tunnel / Tailscale exposure (see Security below). |

In the container these are fixed and you should **not** override them: `ARGUS_DB=/data/argus.db`,
`ARGUS_BACKUP_DIR=/data/backup`, `ARGUS_STATIC_DIR=/app/web/dist`, `ARGUS_CLAUDE_DIR=/host/claude`,
`ARGUS_PI_DIR=/host/pi`, `ARGUS_PORT=27487`. The `.env` `ARGUS_CLAUDE_DIR`/`ARGUS_PI_DIR` set the
**host** side of the read-only mounts (the container side is hardcoded in `docker-compose.yml`).

---

## Verifying a deployment (`verify.bat`, §10.5)

Two tiers. The smoke tier is the "is everything OK" gate; the bench tier is opt-in.

```bat
verify.bat            REM smoke tier (default, every-run)
verify.bat --bench    REM smoke + opt-in performance harnesses
```

**Smoke** runs, in order, failing fast on the first problem:
1. Server test suite (`bun test ./test`) — the §-contract fixtures (election, status machine, identity, cost, exhaustiveness, installer round-trip, shim collector-down).
2. Web test suite (`cd web && bun run test`).
3. Typechecks (server + web).
4. UI build (`bun run build` → `web/dist`, what the container serves).
5. Ephemeral `docker compose up` → wait healthy → **seed** a couple of sessions via the ungated `/api/ingest/cc` route → assert `/api/snapshot` + `/api/status` return the documented shape on populated data → `compose down`.
6. **Egress smoke** (§11.2): assert no external-host literal appears anywhere in the shipped source (`src/` + `web/src` + `integrations/`). This is the load-bearing zero-egress gate, pinned by `test/egress-static.test.ts`. (A container-runtime `wget` check runs too but is corroborating-only — see Zero-egress below.)

> Smoke needs Docker running (for step 5). For a fast, deterministic compose step, point `.env`'s
> `ARGUS_CLAUDE_DIR`/`ARGUS_PI_DIR` at two **empty** dirs before running, so the ephemeral
> container has nothing to backfill.

**`--bench`** additionally spins a fresh-volume ephemeral container with `ARGUS_DEMO=1` and runs
the ingest-throughput harness. **It is report-only:** it prints the measured rate and a
PASS/BELOW verdict and exits 0 even when below target (set `BENCH_STRICT=1` to make below-target
a hard failure). On this hardware ARGUS sustains ~1.3–1.45k ev/s, **below** the §13 ≥2000 target,
because the writer commits 200-row transactions synchronously before the ingest response — the
number is real and surfaced in [scripts/bench/README.md](scripts/bench/README.md), not massaged.
Raising it is a future perf change (Appendix B item 18c). Other §13 benches (SSE latency,
1M-row query, shim p95) are documented hardware-gated stubs; Playwright first-paint (~110 ms,
≤1 s budget) is measured by the e2e (`bun run test:e2e`).

---

## Backups (§12.7)

The server writes a daily backup automatically — a `VACUUM INTO /data/backup/argus-<date>.db`
on boot (deferred ~60 s) and every 24 h thereafter. It keeps the newest `ARGUS_BACKUP_KEEP`
(default 7), **rotating oldest-first** (it prunes before writing so the new file has room).
A backup that can't be written (e.g. the disk is full) is **skipped, logged, and surfaced —
never left half-written**. Backup state is visible at `/api/status` → `backup{}`
(`last_backup_at`, `last_backup_ok`, `last_backup_error`) and the web Status view.

Backups live inside the `argus-data` volume alongside the DB. To restore, stop the container and
copy a chosen `argus-<date>.db` over `/data/argus.db` in the volume (e.g. via a throwaway
`docker run` that mounts the volume), then start again.

---

## Disk-full / degraded mode (§10.4)

ARGUS will not crash or corrupt its DB when the disk fills (WAL + atomic writes). On a
`SQLITE_FULL`/write-I/O error during a flush, the writer latches **degraded read-only mode**:
- Ingest returns **507 Insufficient Storage** (events stop being written; the tailer pauses).
- **Reads keep working** — the deck stays usable, showing what was already captured.
- `/api/status` → `writer.degraded: true` (+ `lastFlushError`); the web Status view shows it.
- The latch clears on **process restart** (a restart re-probes free space) — free up disk, then
  `stop.bat` + `start.bat`.

`/api/status` → `disk{}` reports `db_bytes` / `wal_bytes` / `backup_bytes`, and when you set
`ARGUS_DISK_SOFT_LIMIT` (bytes), a `projected_days` estimate to that soft limit (null on an idle
DB). Use it to get ahead of a fill.

---

## Installing the capture hooks (§12.13)

ARGUS captures via two host-side integrations, installed independently of the container (they
edit your local CC/PI config, not the deck). They are **USER actions** — run them when you want
ARGUS to see your agents; the container runs fine without them (it also tails the log files
directly, read-only).

- **Claude Code:** `install-cc-hooks.bat` adds ARGUS hook entries to `~/.claude/settings.json`.
  It is CAS-safe (won't clobber a concurrent edit), idempotent, and reversible by marker
  (`uninstall-cc-hooks.bat` removes only ARGUS's entries, leaving yours). Flags pass through:
  `--force` (override the running-CC caution), `--http` (native-http hooks instead of the
  command shim — opt-in per §12.12), `--port N` (custom port). The default command-shim path is
  non-blocking and bounded even if the collector is down (proven in `test/shim.test.ts`).
- **PI:** `install-pi-extension.bat` copies the ARGUS extension into your PI extensions dir;
  it takes effect on the next PI session. `uninstall-pi-extension.bat` removes it.

The install/uninstall round-trip is byte-exact and covered by the suite
(`installer-cc.test.ts` / `installer-pi.test.ts`, run by `verify.bat` step 1).

---

## Security & exposure (§11.1, §8.1)

The default posture is a **single-user loopback deck**: the host publishes
`127.0.0.1:27487:27487` (loopback only — not reachable from the LAN), `ARGUS_TOKEN` is unset, so
reads are open and mutations are disabled. This is correct for a personal machine.

To expose it (SSH tunnel / Tailscale), set both `ARGUS_TOKEN` and `ARGUS_INGEST_TOKEN` in `.env`
and restart. Reads then require the admin token (`x-argus-token` header or `?token=` on the SSE
stream), mutations require it, and ingest requires the ingest token. Note: the **web client's**
token wiring for the remote case is deferred (Appendix B item 17g) — for v1, a tunneled deck is
reachable via the API with a token, but the bundled UI assumes the loopback (token-off) case.

### Zero-egress (§11.2)

ARGUS makes no outbound calls at runtime. The guarantee is enforced mechanically by the egress
smoke (`verify.bat` step 6): a static scan that fails if any external-host literal
(`http(s)://` other than loopback) appears in the shipped source. The container-runtime `wget`
check is corroborating-only — on a default Docker bridge network egress is *permitted*, so that
check can't prove the negative; the **static source gate is the real guarantee** (pinned by
`test/egress-static.test.ts`). A rigorous internal-network / SYN-counting run is a documented
future hardening (Appendix B item 18a).

---

## Quick troubleshooting

| Symptom | Likely cause / fix |
|---------|--------------------|
| Deck "hangs" on first run | First-boot backfill of a large `~/.claude`. Wait (HTTP stays up); or lower `ARGUS_TAIL_WINDOW_DAYS`/`ARGUS_MAX_WATCHED`. Not a crash — see First run. |
| `start.bat` never reports healthy | Check `logs.bat`. A huge cold scan can exceed the wait loop — re-run, or seed empty tail dirs. Confirm Docker Desktop is running. |
| `seed-demo.bat` → 403 `demo_disabled` | The server isn't running with `ARGUS_DEMO=1`. Use `dev.bat`, or set `ARGUS_DEMO=1` in `.env` then `start.bat`. |
| Ingest returns 507 | Degraded read-only mode — disk is full. Free space, then `stop.bat` + `start.bat`. See Disk-full. |
| `verify.bat` fails at step 5 | Docker not running, or a real shape regression. The step prints the failing assertion + `compose logs`. |
| A `.bat` errors like `'tlocal' is not recognized` | The file lost its CRLF line endings (Appendix B item 18f). Re-checkout; the `.gitattributes` `*.bat text eol=crlf` rule restores it. |

---

For the design rationale behind any of this, read [../design/DESIGN.md](../design/DESIGN.md) §10–§13
and Appendix B (items 15, 17b, 18 cover the Plan-4 ops surface).
