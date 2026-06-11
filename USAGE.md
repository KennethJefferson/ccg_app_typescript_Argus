# USAGE

How to use what's in this repository today, and how to continue it.

## 1. Run the ARGUS core engine

```bash
cd __solutions/argus/app
bun install
bun run dev                # http://127.0.0.1:27487
```

Seed a demo fleet (3 sessions: one waiting on a permission → `needs_you`, one `working` with a subagent tree, one `idle` PI session with reported costs):

```bash
ARGUS_URL=http://127.0.0.1:27487 bun run seed
curl http://127.0.0.1:27487/api/snapshot   # statuses + money + max_rowid
curl http://127.0.0.1:27487/api/usage      # elected-only cost aggregates
curl -N http://127.0.0.1:27487/api/stream  # SSE: hello → replay → live frames
```

Useful env (full table in `__solutions/argus/app/README.md`): `ARGUS_PORT`, `ARGUS_DB`, `ARGUS_TOKEN` (admin; enables mutation), `ARGUS_INGEST_TOKEN` (append-only), `ARGUS_REDACT_CONTENT=1` (drop payload bodies, keep identity/counts).

Verify the build: `bun test` (123) and `bun run typecheck` (clean). Tag: `core-v0.1`.

## 2. Read the project record

- **Design:** `__solutions/argus/design/DESIGN.md` — v2.1, audited; Appendix A = audit provenance, Appendix B = 13 binding implementation errata.
- **Audit:** `__solutions/argus-design-grill/grill-report-narrative.md` (human-readable, 13 findings) and `grill-report.md` (full machine record).
- **Architecture diagram:** open `__solutions/Diagrams/arch_argus-end-to-end-architecture_*.html` in any browser (built-in `⋯` → Copy/PNG/PDF export).
- **Session transcripts:** `__docs/*.txt` (plain) and the same-named `.html` (interactive: timeline, phases, search).

## 3. Continue the build (Claude Code)

The remaining phases, in order — each starts with `superpowers:writing-plans` against DESIGN.md, then executes with `superpowers:subagent-driven-development`:

1. **Plan 2 — capture plane:** CC/PI transcript parsers (+ identity fixtures §4.2a), the file tailer (deterministic event_ids — that determinism IS the tail dedup guarantee), CC hook shim + PI extension + safe installers (§12.13), agents/tasks table maintenance (Appendix B #11).
2. **Plan 3 — web UI:** §9 — React 19 + Vite + Tailwind v4, attention-first Fleet, Live Tail, Session detail (Transcript/Timeline/Tree/Context), Usage, Status. `bun run seed` is the dev fixture. Note: `GET /` currently 403s by fail-closed design — api.ts needs a static-asset auth class.
3. **Plan 4 — ops:** Docker/compose (§10.1), batch files (§10.2), verify.bat bench tier + egress smoke (§10.5, §11.2), disk-exhaustion surfacing (§10.4).

A second audit round is also available: the grill's round 2 can re-interrogate the 13 branches against v2.1 (`__solutions/argus-design-grill/resume-driver.mts` — see that folder's oplog; state is replay-driven, never hand-edited).

## 4. Skill dependencies (for the workflow, not the app)

`superpowers` · `grill-team-CCworkflow` · `team-workflow` (PI bridge for the external judge) · `arch2image` · `logdump` / `loghtmldump`. The app itself needs only Bun ≥ 1.3.
