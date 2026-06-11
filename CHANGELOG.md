# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). **Append-only.**

## [0.4.0] - 2026-06-11

ARGUS is now **feature-complete**: all four implementation plans shipped and tagged (`core-v0.1` → `capture-v0.2` → `ui-v0.3` → `ops-v0.4`). This release adds the ops & hardening layer and rehomes the repository.

### Added
- **ARGUS ops & hardening, Plan 4 of 4** (git tag `ops-v0.4`): multi-stage non-root `Dockerfile` (bun build UI → bun runtime) + `docker-compose.yml` (loopback `127.0.0.1` publish, read-only host mounts, healthcheck `start_period: 120s` for large cold-start scans) + `docker-compose.dev.yml`; the §10.2 Windows batch control surface (`start`/`stop`/`logs`/`status`/`dev`/`clean`/`teardown`/`seed-demo` + four installer wrappers over the existing `integrations/`); two-tier `verify.bat` (smoke: suites + typechecks + UI build + ephemeral compose-up + seed + `/api` shape-assert + zero-egress static gate; `--bench`: ingest-rate harness); `README.ops.md` operator runbook.
- **Backend hardening (additive, money-path untouched):** cold-start tailer `drain()` yields every 50 files so HTTP stays responsive during first-boot backfill (Appendix B 15, RESOLVED); writer **degraded read-only mode** on `SQLITE_FULL` (ingest → 507, surfaced in `/api/status`, reads stay up — §10.4); daily `VACUUM INTO` backup with keep-7 rotate-before-write (§12.7); `/api/status` now exposes `disk{}` (db/wal/backup sizes, soft-limit, projected-days) + `backup{}` + `writer.degraded`.
- **Zero-egress static gate** (§11.2): `verify.bat` fails if any external-host literal appears in the shipped source (`src/` + `web/src` + `integrations/`), regression-pinned by `test/egress-static.test.ts`.
- **DESIGN.md Appendix B → item 18:** consolidated Plan-4 ops errata (static-gate-as-§11.2-enforcement, ccusage-corpus coverage gap, honest ingest-throughput reality ~1.3–1.45k ev/s vs the ≥2000 target, native-http deferral, batch CRLF hazard, compose-smoke seed path).
- **End-to-end architecture diagram refreshed** to the complete system (PUSH/TAIL → election/money → read API/SSE → React deck) — `__solutions/Diagrams/arch_argus-end-to-end-architecture_20260611-*.html`.

### Changed
- **Repository rehomed** to `ccg_app_typescript_Argus` (the prior `ccg_ccSkill_Argus` remote was deleted; full 4-tag commit history preserved).

### Verification
- Server **225 tests / 0 fail** + typecheck clean; web **74 / 0** + typecheck + build; Playwright e2e **3 pass** (first paint ~110–165 ms); `verify.bat` smoke green end-to-end under Docker.

## [0.3.0] - 2026-06-11

### Added
- **ARGUS web UI, Plan 3 of 4** (git tag `ui-v0.3`): React 19 + Vite + Tailwind v4 + `@tanstack/react-virtual` + `cmdk` + react-router v7 SPA, built to `web/dist` and served by Bun at `/`. Five §9 views — **Fleet** (attention-first 4-up, confirmed/inferred split), **Live Tail** (canvas pulse + virtualized expandable rows + gap banner), **Session Detail** (Transcript/Timeline/Tree/Context tabs + cycle-safe agent forest), **Usage**, **Status** — all pure consumers of the read API + 3-frame SSE (`hello`/`event`/`session`) with reconnect+rehydrate. OKLCH design tokens, bundled Geist fonts (zero external fetch).
- **`GET /` 403 fixed:** new always-allow `"static"` auth class + SPA static route with path-traversal guard (`ARGUS_STATIC_DIR`); the one core-surface change in Plan 3 (server suite 192 → 199).
- **DESIGN.md Appendix B → item 17:** ten UI-build display-plane clarifications/deferrals (Tailwind v4 `:root` token requirement, React store binding contract, deferred Status fields, client SSE token wiring).

### Verification
- Server **199 / 0** + typecheck; web **74 / 0** + typecheck + build; Playwright e2e **3 pass**, first paint ~110 ms (§13 ≤1s budget met). Built task-by-task under two-stage review (a real defect caught every task — silent CSS-token tree-shake, virtualizer row overlap, empty agent-forest on a 2-cycle).

## [0.2.0] - 2026-06-10

### Added
- **ARGUS capture plane, Plan 2 of 4** (git tag `capture-v0.2`): the data sources that feed the engine. CC + PI transcript **parsers** (`src/parsers/`), deterministic **tail event ids** (same file line → same id → `INSERT OR IGNORE` dedup), the §3.3 polling **file tailer** (chokidar v4, read-only, deterministic replay), `maintain.ts` (agents/tasks/title/branch — Appendix B 11), `liveness.ts` (B9 registry pidFresh→derive), `seq-gaps.ts` (§6.4), the **CC hook shim** (`argus-cc-shim.mjs`, G3 unbreakable exit-0 + watchdog) + **PI extension** (`argus-pi.ts`, ring-buffer single-flight push) + safe **installers** (§12.13 CAS/marker contract), and §4.4 exhaustiveness + §4.2a identity tests.
- **Both money guarantees proven full-stack:** CC keyed payloads (B1); PI responseId-hoist push≡tail convergence → exactly one `elected = 1` row, cost counted once (B2; real-data proof: raw 26668 tok vs elected 13334). **Live READ-ONLY smoke** observed this machine's real `~/.claude` + `~/.pi` and captured the live session (pid + 19 agents incl. its own builder) with zero writes.
- **DESIGN.md Appendix B → items 14–16:** PI epoch-seq-reuse data loss (B14), cold-start blocking drain (B15, fixed in 0.4.0), consolidated capture-plane clarifications (B16).

### Verification
- **192 tests / 0 fail**; typecheck clean. Built task-by-task under two-stage review (head-SHA false-reread, sweep-not-dirtying appends, MAX(ts)/MAX(seq) divergence, PI ring-buffer overwrite, transcript_path upsert — all caught + pinned).

## [0.1.0] - 2026-06-10

### Added
- **Research corpus** (`__research/`): 8 parallel research passes (X, Reddit, GitHub prior-art, IndyDevDan blueprints, agent-OS design survey, OTel/docs, local CC+PI ground truth, Obsidian vault) + synthesis with 15 locked decisions (D1–D15).
- **ARGUS Design v2.1** (`__solutions/argus/design/DESIGN.md`): externally audited via a 13-branch grill (Claude persona panel, every verdict cast by Codex/GPT-5.5 over the PI bridge); all 13 confirmed defects folded in (v2); Appendix B added with 13 binding implementation errata discovered during the core build (v2.1). Design changelog tracked separately in `__solutions/argus/design/CHANGELOG.md`.
- **Audit record** (`__solutions/argus-design-grill/`): decision tree + rulings (kernel-owned), 44 verified panel answers, narrative report (13 findings, 4 cross-cutting themes), full machine report, replay-based resume driver.
- **ARGUS core engine, Plan 1 of 4** (`__solutions/argus/app/`, git tag `core-v0.1`): Bun + Hono + bun:sqlite. Canonical 25-kind event envelope; shared ingest pipeline (validate → normalize → scrub → cap, identity-preserving redaction); serialized writer with savepoint-nested, order-independent **money election** (unkeyed-usage quarantine — aggregates can never double-count); **total** session status machine (needs_you/working/idle/done/error/unknown, 22-fixture §6.1 contract set); context gauge; variant-guarded cost engine with UTC 5h-block math; authority matrix (token-off ⇒ mutation disabled, host guard, fail-closed); SSE hub (hello/reset, rowid replay, full-row session_version frames, slow-client kill); 16-route REST surface; demo-fleet seeder + e2e smoke. **123 tests / 0 fail; typecheck clean; live-boot verified.** Built task-by-task via subagent-driven development with two-stage review per task (~30 defects caught pre-merge).
- **Implementation plan** for Plan 1 (`__solutions/argus/plans/2026-06-10-argus-core.md`); Plans 2–4 (capture plane, web UI, Docker/ops) defined and pending.
- **End-to-end architecture diagram** (`__solutions/Diagrams/arch_argus-end-to-end-architecture_*.html`), self-contained HTML+SVG with export toolbar.
- **Session transcripts** (`__docs/`): full working-session record as plain text + interactive single-file HTML.
- Project root docs: `README.md`, `CLAUDE.md`, `USAGE.md`, this `CHANGELOG.md`; `.gitignore`; repository initialized and synced to GitHub (`ccg_ccSkill_Argus`), with the core engine's pre-init commit history preserved on branch `app-core-history`.
