# ARGUS Design — Changelog

Keep-a-Changelog style. Each v2 change cites the grill branch `[B#]` that forced it. Full audit: `__solutions/argus-design-grill/grill-report-narrative.md`.

## [v2.1] — 2026-06-10 — implementation errata from the core build

Plan 1 (core engine, `app/` tag core-v0.1) was built task-by-task under two-stage review (spec + quality per task, 120-test suite). Ten contract clarifications were discovered and folded back as **Appendix B** in DESIGN.md — headline items: redaction must preserve natural-key identity fields or money accounting silently zeroes (§11.3/§5.3, found as a live bug); variant model ids price via exact rows only (§7); five §6.1 status-machine refinements incl. terminal-kind gating and unwindowed terminal-error stickiness; SSE replay implemented as bounded server-side paging (§8.2); auth fail-closed hardenings (§8.1). Plans 2 and 4 inherit explicit obligations (Appendix B items 9–10). No architecture changes.

## [v2] — 2026-06-10 — post-grill consolidation

Status moved DRAFT → **VETTED**. All 13 confirmed defects from the round-1 grill folded in. No architecture changes — every change makes an implicit *contract* explicit. Two changes required a values decision (the trust model and the money-election posture); both are now stated outright rather than implied.

### Added
- **§0 Trust model** — ARGUS declared a single-user, loopback-**perimeter-trust** tool. Resolves the central ambiguity behind B4/B13: it does not attempt per-process authorization (futile on a single-user box) and says so, while still enforcing an HTTP capability split for misconfigured/tunnelled cases. `[B4, B13]`
- **§3.5 G3 containment matrix** — every "can never harm" vector paired with its mechanism; residuals (PI module-load, async-rejection) named, not hidden. `[B9]`
- **§4.2a Identity & attribution matrix** — per-artifact derivation of session_id/source_app/cwd/agent/title/git_branch, backed by vendored sample payloads; canonical identity = normalized full cwd (source_app is display-only). `[B10]`
- **§4.4 Producer/consumer matrix (all 25 kinds)** + a generated exhaustiveness test (every kind has a producer or is marked synthesized/reserved; every parser line maps to a kind). `[B1, B5, B6]`
- **§5.1 `msg_index` table** — the dedup/election spine the v1 DDL referenced ("side index table") but never declared. Plus `gaps` table, `elected`/`session_version`/`attention_inferred` columns. `[B2, B6, B7, B9]`
- **§5.3 Election rule** — deterministic, arrival-order-independent: which row counts for money. Unkeyed usage **quarantined from totals by default**. `[B2]`
- **§5.4 Prune scope table** — exactly what a prune deletes vs keeps. `[B11]`
- **§6.1 `unknown` state + ACTIVITY_KINDS + logical ordering** — makes the status machine **total**; heartbeats excluded from activity; late tail backfill can't reopen newer attention; no unconditional attention expiry. `[B1]`
- **§6.4 Recoverability taxonomy + durable gap markers** — `R`/`P` per kind; collector-down windows write `gaps` rows rendered as hatched timeline bands. `[B6]`
- **§8.1 Authority model** — capability split (read/ingest/mutate) × token-on/off as a table; **two tokens** (admin + append-only ingest); mutating endpoints **refuse when no token is set**; Host/Origin (DNS-rebinding) guard. `[B13]`
- **§8.2 Complete live-update contract** — two frame families with distinct id schemes (event=rowid, session=`session_version`), normative reconnect algorithm, snapshot-rebase-on-hello, slow-client 1MB cap. `[B7]`
- **§10.4 Disk-exhaustion failure mode** — degraded read-only on SQLITE_FULL; backup-failure handling; soft-limit surfacing. `[B11]`
- **§10.5 `verify.bat` inventory** — authoritative, two-tier (smoke/bench), every test labeled with an enforcement class. `[B8]`
- **§11.0 Threat model** — in-scope / out-of-scope stated; same-origin CORS explicitly *not* claimed sufficient. `[B4]`
- **§12.13 Installer contract** — atomic temp-write + **compare-and-swap recheck** against the diffed bytes (closes the TOCTOU window); parsed port-agnostic markers; node-launched command; PI lifecycle-bounded uninstall. `[B12]`
- New accepted risks **K8** (perimeter trust), **K9** (speculative PI kind mappings), **K10** (http hooks opt-in). `[B13, B9, B12]`

### Changed
- **G2** "zero-config" → scoped: zero-config gives history + liveness + *inferred* attention; precise attention needs hooks. `[B9]`
- **G3** "can never harm" → backed by §3.5 matrix; "byte-capped emitters" → caps at **ingest** (shim stays dumb). `[B9, B5]`
- **G4** ccusage parity → parity with a **pinned** version + pricing snapshot (not "latest"); `unpriced` provenance added. `[B3]`
- **§3.1** CC hook command → explicit `node` launcher; native http hooks → **opt-in** until a collector-down behavioral test exists. `[B12]`
- **§3.2** PI "1:1 by name" mapping → **removed**, replaced by the §4.4 matrix. `[B5]`
- **§3.3** Tailer → feeds the **shared ingest pipeline**, not the writer queue directly; bounded watch-set lifecycle (admission/eviction/budget) + reader-side line cap; offset-id invalidation on reread. `[B5, B11]`
- **§5.2** Backpressure → two-tier (count **and** bytes); tailer pauses rather than 503s. `[B5, B11]`
- **§6.1** "any event in last 60s" → "any ACTIVITY_KIND event" (heartbeats no longer pin `working`). `[B1]`
- **§7** Cost engine → full in-doc 5h-block algorithm (UTC basis, gap rule, resets_at), burn/projection formulas with idle guard, provider-scoped longest-prefix pricing with variant guard, aggregate incompleteness markers. `[B3]`
- **§9.2** Fleet → confirmed vs inferred needs_you **counted and sorted separately**; stale/unknown sessions in their own muted group; gap bands in timelines. `[B1, B9]`
- **§11.2** Zero-egress → smoke asserts **zero attempted outbound connections**, not just feature-pass-under-block. `[B4]`
- **§11.4** "never calls an LLM" → "**zero LLM calls in v1, period**; Phase-2 summaries opt-in/off-by-default". `[B9]`
- **§11.5** Scrubber → runs in the shared pipeline below both paths; server never logs query strings. `[B5, B13]`
- **K3/K7** rewritten to state the count-vs-money boundary and the shared-failure-domain honestly. `[B2, B9]`

### Rejected (55 considered and ruled out — recorded so they're not re-proposed)
- Fabricating `permission_decision` event rows to fix B1 — corrupts the raw-event boundary; use derived/synthesized clears instead.
- Unconditional 30-min attention expiry — defeats the purpose of surfacing long waits; a sort/visual `stale_attention` flag instead.
- ±120s `(session_id, model)` money fallback — order/clock-dependent; replaced by deterministic election.
- "Read-only default = privacy" and "feature-pass-under-egress-block = zero egress" — both rejected as non-proofs.
- Restoring the settings.json backup on uninstall — clobbers post-install edits; reverse by marker instead.
- Single shared token enforcing per-principal authority — one secret can't separate operator/agent/emitter; two tokens + stated perimeter model instead.

### Not yet done (round-2 grill would close these)
- 17 spawned follow-up questions remain queued (one+ per branch; listed in the narrative report). They interrogate the v2 fixes themselves (e.g. "is quarantine-unkeyed the right default?", "should native http hooks ship in v1 at all?"). v2 answers the round-1 `evidence_required`; round 2 would test whether the answers hold and move branches contested → resolved.
