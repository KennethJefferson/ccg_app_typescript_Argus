# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). **Append-only.**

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
