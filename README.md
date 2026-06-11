# ARGUS — Observability Deck for Local Claude Code + PI Agents

> *Argus Panoptes, the hundred-eyed watchman. "Every agent. Every move. Live."*

A **TypeScript/Bun-based observability application**: one local web deck showing every Claude Code (CC) and PI agent on your machine — live state, history, and cost — grouped attention-first (**Needs You → Working → Idle → Done**). This repository is the complete project: research corpus, externally-audited design, the **fully shipped** engine + capture plane + web UI + ops packaging, audit trail, and session transcripts — created end-to-end by Claude Code.

## Status — feature-complete (all 4 plans shipped)

| Phase | State |
|---|---|
| Research (8 parallel passes, 21 reference repos) | ✅ `__research/` |
| Design v2.1 — externally audited (13-branch grill, all fixes folded in) | ✅ `__solutions/argus/design/DESIGN.md` |
| **Plan 1 — core engine** (envelope → election → status → cost → SSE/REST) | ✅ tag `core-v0.1` |
| **Plan 2 — capture plane** (parsers, tailer, CC shim, PI extension, installers) | ✅ tag `capture-v0.2` |
| **Plan 3 — web UI** (Fleet / Live Tail / Session / Usage / Status) | ✅ tag `ui-v0.3` |
| **Plan 4 — Docker, ops batch files, verify suite, hardening** | ✅ tag `ops-v0.4` |

**Green across the board:** server **225 tests / 0 fail** + typecheck; web **74 / 0** + typecheck + build; Playwright e2e **3 pass**; `verify.bat` smoke passes end-to-end under Docker.

## Quickstart

**Dev (Bun, hot-reload):**
```bash
cd __solutions/argus/app
bun install
bun test ./test     # 225 pass   (NOT bare `bun test` — it crawls gitignored __references/)
bun run typecheck   # clean
bun run dev         # serves http://127.0.0.1:27487 (deck at /, API + SSE)
ARGUS_URL=http://127.0.0.1:27487 bun run seed   # demo fleet
```

**Container (Docker Desktop):**
```bash
cd __solutions/argus/app
copy .env.example .env      # then set ARGUS_CLAUDE_DIR / ARGUS_PI_DIR to your home paths
start.bat                   # build + compose up + wait healthy → open http://127.0.0.1:27487/
verify.bat                  # smoke: suites + ephemeral compose shape-assert + zero-egress gate
```

See `__solutions/argus/app/README.md` for the API table and env vars, `__solutions/argus/app/README.ops.md` for the operator runbook (batch files, backup, degraded mode, installers), and `USAGE.md` for the full project tour.

## Repository layout

```
__research/            8 research passes + synthesis (the "why build this")
__solutions/argus/
  design/DESIGN.md     Design v2.1 — VETTED + Appendix B implementation errata
  design/CHANGELOG.md  v1 → v2 → v2.1 design history
  app/                 THE CORE ENGINE (Bun + Hono + bun:sqlite) — tag core-v0.1
__solutions/argus-design-grill/   Full external audit: tree, rulings, panel record, reports
__solutions/Diagrams/  End-to-end architecture diagram (self-contained HTML+SVG)
__docs/                Complete session transcripts (txt + interactive HTML)
__templates/, .claude/ Project scaffolding
```

## Provenance (how this was built)

1. **Research:** 8 parallel agents swept X, Reddit, GitHub (15+ repos cloned), IndyDevDan's blueprints, OTel docs, and local CC/PI ground truth → `__research/00-SYNTHESIS.md` (15 locked decisions).
2. **Design audit ("grill"):** a Claude persona panel interrogated the design branch-by-branch; **every verdict was cast by an external model (Codex/GPT-5.5)** via the PI team-bridge. 13 confirmed defects → folded into DESIGN v2.
3. **Build:** subagent-driven development across all four plans — fresh implementer per task, two-stage review (spec compliance, then code quality) per task, a real defect caught nearly every task pre-merge (including a redact-mode bug that would have silently zeroed all cost accounting, and a zero-egress gate that was a no-op until a final-task review proved it). 18 contract clarifications discovered during build → DESIGN.md Appendix B (each binding on later plans). Every milestone tagged only after a green whole-suite + (where applicable) live verification.

## Skill dependencies

**To run the app:** [Bun](https://bun.sh) ≥ 1.3 for dev; Docker Desktop to run the container.

**To reproduce the workflow that built it** (Claude Code skills used; needed only if you want to re-run the pipeline, not to use ARGUS):

| Skill | Role |
|---|---|
| `superpowers` (brainstorming, writing-plans, subagent-driven-development, TDD) | planning + build discipline |
| `grill-team-CCworkflow` | the design audit harness (CC panel, external judge) |
| `team-workflow` (PI + team-manager extension) | the bridge that lets Codex/GPT-5.5 cast audit verdicts |
| `arch2image` | the architecture diagram in `__solutions/Diagrams/` |
| `logdump` / `loghtmldump` | the session transcripts in `__docs/` |

## Trust model (§0 of the design)

Single-user, loopback-perimeter tool: published on `127.0.0.1` only, **zero network egress, zero LLM calls in v1**, token-off default = read+ingest open / **mutation disabled**, observability can never harm the observed agents (fire-and-forget emitters, byte caps, fail-closed auth).
