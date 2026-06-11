# CLAUDE.md — project guide for Claude Code sessions

## What this is

ARGUS: an observability deck for local Claude Code + PI agents. The project is design-driven and phase-gated — **read `__solutions/argus/design/DESIGN.md` (v2.1) before changing anything**; its Appendix B errata are BINDING contract clarifications discovered during the core build.

## Where things live

- **Design (normative):** `__solutions/argus/design/DESIGN.md` (v2.1 + Appendix B → item 18) + `CHANGELOG.md`
- **The app (shipped — all 4 plans, tags `core-v0.1`→`capture-v0.2`→`ui-v0.3`→`ops-v0.4`):** `__solutions/argus/app/` — `README.md` covers API/env, `README.ops.md` covers Docker/batch/verify/backup. Suite must stay green: `bun test ./test` + `bun run typecheck` (server **225**), `cd web && bun run test` (web **74**). The web SPA lives in `app/web/`.
- **Implementation plans:** `__solutions/argus/plans/` — all four executed (2026-06-10/11). Any new feature: write a plan with `superpowers:writing-plans` before touching code.
- **Audit record:** `__solutions/argus-design-grill/` (tree.json + rulings are kernel-owned — NEVER hand-edit; use the replay driver `resume-driver.mts`)
- **Research provenance:** `__research/` (read-only context)
- **`__references/` is gitignored** (656MB of cloned third-party repos with their own licenses)

## House rules for this repo

1. **DESIGN.md wins.** Plan or code conflicting with the design = flag it, don't silently pick. Implementation-discovered contract gaps go into Appendix B as numbered errata.
2. **Build method:** subagent-driven development — fresh implementer per task, spec review then quality review, fixes via SendMessage to the same implementer, re-review on Critical findings. Reviews must PROBE (scratch scripts, hostile inputs), not just read.
3. **The money path is sacred:** aggregates read `elected = 1` rows only; anything touching election (`src/election.ts`), redaction identity fields, or the status machine's §6.1 fixtures needs its full test set green and pinned.
4. **app/ commit style:** scope by plane — `feat(core|capture|ui|ops):` / `fix(...)` / `test(...)` / `docs(...)`; the app repo history pre-init lives on branch `app-core-history`.
5. **Appendix B obligations are discharged** (Plans 1–4 complete): the binding errata that drove the build are folded in (items 1–18). Remaining items are explicit *deferrals*, not pending work — see item 18 (ingest throughput < 2k ev/s, ccusage-corpus test, §11.2 SYN-counting sidecar) and items 14/17 (PI epoch-seq remediation, the deferred Status fields + client SSE token). Pick these up only as a deliberate new plan.

## Quick verification

```bash
cd __solutions/argus/app && bun test && bun run typecheck
bun run dev   # then: ARGUS_URL=http://127.0.0.1:27487 bun run seed && curl :27487/api/snapshot
```
