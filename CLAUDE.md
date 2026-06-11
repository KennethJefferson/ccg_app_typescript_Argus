# CLAUDE.md — project guide for Claude Code sessions

## What this is

ARGUS: an observability deck for local Claude Code + PI agents. The project is design-driven and phase-gated — **read `__solutions/argus/design/DESIGN.md` (v2.1) before changing anything**; its Appendix B errata are BINDING contract clarifications discovered during the core build.

## Where things live

- **Design (normative):** `__solutions/argus/design/DESIGN.md` + `CHANGELOG.md`
- **Core engine (shipped, tag `core-v0.1`):** `__solutions/argus/app/` — its own README covers API/env; suite must stay green (`bun test`, `bun run typecheck`)
- **Implementation plans:** `__solutions/argus/plans/` — Plan 1 executed; write Plans 2–4 with `superpowers:writing-plans` before touching code
- **Audit record:** `__solutions/argus-design-grill/` (tree.json + rulings are kernel-owned — NEVER hand-edit; use the replay driver `resume-driver.mts`)
- **Research provenance:** `__research/` (read-only context)
- **`__references/` is gitignored** (656MB of cloned third-party repos with their own licenses)

## House rules for this repo

1. **DESIGN.md wins.** Plan or code conflicting with the design = flag it, don't silently pick. Implementation-discovered contract gaps go into Appendix B as numbered errata.
2. **Build method:** subagent-driven development — fresh implementer per task, spec review then quality review, fixes via SendMessage to the same implementer, re-review on Critical findings. Reviews must PROBE (scratch scripts, hostile inputs), not just read.
3. **The money path is sacred:** aggregates read `elected = 1` rows only; anything touching election (`src/election.ts`), redaction identity fields, or the status machine's §6.1 fixtures needs its full test set green and pinned.
4. **app/ commit style:** `feat(core):` / `fix(core):` / `test(core):`; the app repo history pre-init lives on branch `app-core-history`.
5. Plan 2 obligations: Appendix B items 1, 2, 9, 11 (identity-preserving payload shapes, natKey chain consistency, deterministic tail event_ids, agents/tasks maintenance). Plan 4: items 10, 12.

## Quick verification

```bash
cd __solutions/argus/app && bun test && bun run typecheck
bun run dev   # then: ARGUS_URL=http://127.0.0.1:27487 bun run seed && curl :27487/api/snapshot
```
