# USAGE

How to run the (feature-complete) ARGUS deck, and how the project was built.

## 1. Run ARGUS

### Option A — Docker (the intended deployment)

```bash
cd __solutions/argus/app
copy .env.example .env       # set ARGUS_CLAUDE_DIR / ARGUS_PI_DIR to your ~/.claude and ~/.pi/agent
start.bat                    # build image + compose up + wait healthy
# open http://127.0.0.1:27487/   → the live deck
```

Batch control surface (next to `Dockerfile`): `start` / `stop` / `logs` / `status` / `dev` (hot-reload overlay) / `clean` (drop image, keep data) / `teardown` (drop data — gated) / `seed-demo`. Capture installers: `install-cc-hooks.bat`, `install-pi-extension.bat` (+ their uninstallers). Full reference: `__solutions/argus/app/README.ops.md`.

### Option B — Bun dev (no container)

```bash
cd __solutions/argus/app
bun install
bun run dev                # http://127.0.0.1:27487 (deck + API + SSE, hot-reload)
ARGUS_URL=http://127.0.0.1:27487 bun run seed
curl http://127.0.0.1:27487/api/snapshot   # statuses + money + max_rowid
curl -N http://127.0.0.1:27487/api/stream  # SSE: hello → replay → live frames
```

The deck tails `~/.claude` and `~/.pi/agent` **read-only** automatically; the demo seeder posts a 3-session fleet (one `needs_you`, one `working` with a subagent tree, one `idle` PI session with costs).

Useful env (full table in `__solutions/argus/app/README.md`): `ARGUS_PORT`, `ARGUS_DB`, `ARGUS_TOKEN` (admin; enables mutation), `ARGUS_INGEST_TOKEN` (append-only), `ARGUS_REDACT_CONTENT=1` (drop payload bodies, keep identity/counts), `ARGUS_BACKUP_KEEP`, `ARGUS_DISK_SOFT_LIMIT`.

Verify the whole stack: `verify.bat` (smoke — suites + ephemeral compose shape-assert + zero-egress gate) or `verify.bat --bench`. Build gates: `bun test ./test` (225) + `bun run typecheck` (clean). Tags: `core-v0.1` → `capture-v0.2` → `ui-v0.3` → `ops-v0.4`.

## 2. Read the project record

- **Design:** `__solutions/argus/design/DESIGN.md` — v2.1, audited; Appendix A = audit provenance, Appendix B = 13 binding implementation errata.
- **Audit:** `__solutions/argus-design-grill/grill-report-narrative.md` (human-readable, 13 findings) and `grill-report.md` (full machine record).
- **Architecture diagram:** open `__solutions/Diagrams/arch_argus-end-to-end-architecture_*.html` in any browser (built-in `⋯` → Copy/PNG/PDF export).
- **Session transcripts:** `__docs/*.txt` (plain) and the same-named `.html` (interactive: timeline, phases, search).

## 3. How it was built (Claude Code)

All four phases shipped, each written with `superpowers:writing-plans` against DESIGN.md then executed with `superpowers:subagent-driven-development` (fresh implementer + two-stage spec/quality review per task; plans in `__solutions/argus/plans/`):

1. **Plan 1 — core engine** (`core-v0.1`): envelope → ingest pipeline → money election → total status machine → cost/5h-blocks → authority-gated REST + SSE.
2. **Plan 2 — capture plane** (`capture-v0.2`): CC/PI parsers (+ §4.2a identity fixtures), the read-only file tailer (deterministic event_ids — that determinism IS the tail dedup guarantee), CC hook shim + PI extension + safe installers (§12.13), agents/tasks maintenance (Appendix B 11). Both money guarantees proven on live data.
3. **Plan 3 — web UI** (`ui-v0.3`): §9 — React 19 + Vite + Tailwind v4 SPA; the `GET /` 403 fixed via a `"static"` auth class; Fleet / Live Tail / Session / Usage / Status, a pure read-API+SSE consumer.
4. **Plan 4 — ops** (`ops-v0.4`): Docker/compose (§10.1), batch surface (§10.2), `verify.bat` smoke + bench + zero-egress gate (§10.5, §11.2), disk-exhaustion degraded mode + daily backup + cold-start drain-yield (§10.4, §12.7).

**Honest open items** (recorded in DESIGN.md Appendix B 18, none blocking): ingest sustains ~1.3–1.45k ev/s vs the §13 ≥2000 target (synchronous flush — a perf candidate); the ccusage-corpus-vs-pin parity test and the §11.2 internal-network SYN-counting harness are documented deferrals. A second design-audit round is also available — the grill's round 2 can re-interrogate the 13 branches against v2.1 (`__solutions/argus-design-grill/resume-driver.mts`; state is replay-driven, never hand-edited).

## 4. Skill dependencies (for the workflow, not the app)

`superpowers` · `grill-team-CCworkflow` · `team-workflow` (PI bridge for the external judge) · `arch2image` · `logdump` / `loghtmldump`. The app itself needs only Bun ≥ 1.3.
