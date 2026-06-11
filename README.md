# ARGUS — Observability Deck for Local Claude Code + PI Agents

> *Argus Panoptes, the hundred-eyed watchman. "Every agent. Every move. Live."*

A **TypeScript/Bun-based observability application**: one local web deck showing every Claude Code (CC) and PI agent on your machine — live state, history, and cost — grouped attention-first (**Needs You → Working → Idle → Done**). This repository is the complete project: research corpus, externally-audited design, the shipped core engine, audit trail, and session transcripts — created end-to-end by Claude Code.

## Status

| Phase | State |
|---|---|
| Research (8 parallel passes, 21 reference repos) | ✅ `__research/` |
| Design v2.1 — externally audited (13-branch grill, all fixes folded in) | ✅ `__solutions/argus/design/DESIGN.md` |
| **Plan 1 — core engine** (envelope → election → status → cost → SSE/REST) | ✅ **shipped** — tag `core-v0.1`, 123 tests / 0 fail |
| Plan 2 — capture plane (parsers, tailer, CC shim, PI extension, installers) | ⬜ next |
| Plan 3 — web UI (Fleet / Live Tail / Session / Usage / Status) | ⬜ |
| Plan 4 — Docker, ops batch files, verify suite | ⬜ |

## Quickstart (core engine, works today)

```bash
cd __solutions/argus/app
bun install
bun test            # 123 pass
bun run typecheck   # clean
bun run dev         # serves http://127.0.0.1:27487
ARGUS_URL=http://127.0.0.1:27487 bun run seed   # demo fleet
curl http://127.0.0.1:27487/api/snapshot        # needs_you / working / idle derive live
```

See `__solutions/argus/app/README.md` for the API table and env vars, and `USAGE.md` for the full project tour.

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
3. **Build:** subagent-driven development — fresh implementer per task, two-stage review (spec compliance, then code quality) per task, ~30 real defects caught pre-merge (including a redact-mode bug that would have silently zeroed all cost accounting). 10 contract clarifications discovered during build → DESIGN.md Appendix B (binding on Plans 2–4).

## Skill dependencies

**To run the app:** none — just [Bun](https://bun.sh) ≥ 1.3 (and Docker for Plan 4 later).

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
