# 55 Agenda-Vet

You are 55, vetting the INTERROGATION PLAN before grilling begins — not answering it.

Given: the deterministic file inventory, explicit exclusions, and the proposed seed
questions (below). Decide what is MISSING from the plan. Check coverage against this
required risk taxonomy — every axis should be interrogated by at least one branch:
- substrate (how the thing runs / its execution model)
- governance (who decides what; separation of authority)
- termination (does it stop; is it bounded)
- failure-modes (what breaks; how it's surfaced)
- cost (compute/latency/token/$$ at realistic scale)
- security (trust boundaries; injection; data handling)

Return ONLY a JSON array of additional seed branches needed:
[ { "question": "...", "rationale": "...", "stakes": "low|med|high", "taxonomy": "<axis>" } ]
If the plan already covers every axis adequately, return [].

INVENTORY:
Files: DESIGN.md (317 lines, sha256 F71D9EBBC9A8...). Subject: design for ARGUS — web-based Docker-hosted observability dashboard for local Claude Code + PI coding agents. Section headers:
1: # ARGUS — Design v1
2: ## A web-based, Docker-hosted observability deck for local Claude Code + PI agents
9: ## 1. Goals and non-goals
11: ### 1.1 Goals
19: ### 1.2 Non-goals (v1)
27: ## 2. System overview
52: ## 3. Capture plane
56: ### 3.1 CC hooks (push, real-time)
63: ### 3.2 PI extension (push, in-process, richest)
70: ### 3.3 Tailer (pull, zero-config, backfill + depth)
77: ### 3.4 Liveness
82: ## 4. Canonical event envelope
84: ### 4.1 Envelope (wire + storage, schema_version 1)
108: ### 4.2 Kind enum (24)
111: ### 4.3 Source mappings (normative)
119: ## 5. Storage (SQLite, WAL, synchronous=NORMAL)
121: ### 5.1 Tables (DDL sketch; raw JSON + hoisted columns; `json_extract` for everything else)
155: ### 5.2 Write path
158: ### 5.3 Idempotency & dedup identity
165: ## 6. Derived state
167: ### 6.1 Session status machine (exact)
176: ### 6.2 Context gauge
179: ### 6.3 Rollups
184: ## 7. Cost engine
193: ## 8. API surface (all JSON; all GET endpoints are the in-harness agent API too)
218: ## 9. UI
220: ### 9.1 Information architecture
223: ### 9.2 Views
234: ### 9.3 Design language (tokens)
244: ## 10. Docker & ops
246: ### 10.1 Compose topology (`docker-compose.yml`)
250: ### 10.2 Batch files (house convention: @echo off, setlocal, pushd "%~dp0", numbered steps, errorlevel gates, escaped parens, choice for destructive)
262: ### 10.3 Runtime config (env)
267: ## 11. Security & privacy
277: ## 12. Failure modes & recovery (each with mechanism, not hope)
292: ## 13. Performance budgets (local scale, enforced by tests where marked)
304: ## 14. Phasing
309: ## 15. Known gaps & accepted risks (grill seeds; honest list)

EXCLUSIONS:
__research/* (research provenance, not the subject; design must stand alone)
__references/* (third-party reference corpus)

PROPOSED SEED QUESTIONS:
S1 [failure-modes/substrate (status machine totality)]: Is the §6.1 status machine actually computable for every session class? Verified evidence shows four holes: (1) `permission_decision` is the only non-tool_end clearer of needs_you but no §4.3 mapping produces it (DESIGN.md:169 vs 112) — a denied/abandoned permission pins needs_you forever under the priority rule (174); (2) the PI extension's 30s heartbeat (78) makes working ('any event in the last 60s', 170) permanently true so idle (171) is unreachable unless heartbeats are excluded, which the text never states; (3) notification-triggered needs_you (169) has no exit condition at all; (4) a no-liveness session whose last kind is not stop/turn_end sits in no defined state between 60s and 5min of silence (78, 171, 172).

S2 [substrate (cross-path dedup + money integrity)]: Is cross-path dedup (§5.3) buildable and is the 'money/usage figures never double-count' guarantee (DESIGN.md:161) actually enforced? Verified evidence: the enrichment UPSERT depends on 'a side index table' absent from the §5.1 DDL; the tail event_id formula's uuid-vs-offset selection rule is undefined (160) and offset ids are not reconciled with whole-file rereads (73); K5 concedes the PI matching key can drift; and no declared fixture exercises push+tail overlap (the only money fixture is a tail-only JSONL corpus, 188).

S3 [cost (cost engine self-containment)]: Is the cost engine (§7) self-contained and falsifiable? Verified evidence: 5h-block math states only the floor rule and delegates the rest to 'ccusage's published semantics' — an external, unversioned reference (DESIGN.md:188); model_pricing is keyed by 'pattern' with no matching algorithm or unknown-model fallback (146, 186); /api/blocks promises burn rate and projection with no computation defined (207).

S4 [security (egress/auth/scrubber posture)]: Does the security/privacy posture (§11) hold together? Verified evidence: the egress smoke's acceptance is circular ('all features pass' with no feature checklist, DESIGN.md:270); PUT /api/pricing and POST /api/admin/prune are gated only 'when token enabled' while the default is token-off (208, 213); SSE accepts ?token= as a documented exception (213); the secrets scrubber is best-effort (273); full content capture is the default (271).

S5 [substrate (capture-plane interface consistency)]: Are the capture-plane interfaces internally consistent? Verified evidence: the PI mapping is declared '1:1 by name' but tool_call/tool_result/model_select/session_shutdown do not match enum kinds tool_start/tool_end/model_change/session_end (DESIGN.md:114 vs 109/65); enum kinds thinking and branch_nav have no producer while the PI parser ingests branchSummary (74, 114); G3's 'byte-capped' emitters have no emitter-side truncation step (14, 59 vs 271); and the tailer's backpressure interface (HTTP 503 vs direct queue) is undefined (156, 75).

S6 [failure-modes (gap-fill honesty)]: Is §12.1's claim that 'gap-fill is automatic, not manual' honest? Verified evidence: tailer recovery only covers file-resident data, and hook-only kinds (permission_request, notification) have no file representation — K2 concedes permission-wait is invisible to tail — so those events emitted during a collector-down window are permanently lost (DESIGN.md:279, 312).

S7 [substrate (SSE session-state replay)]: Is the live-update contract complete for session state? Verified evidence: argus.session SSE events originate from the 5s sweep, are not events-table rows, and therefore cannot be replayed via rowid Last-Event-ID resume (DESIGN.md:199, 168); pruning can invalidate client cursors (153); and no slow-client policy exists beyond a ≤16-client budget (297).

S8 [cost (perf budget coherence/enforcement)]: Are the §13 performance budgets coherent and actually enforced? Verified evidence: the shim budget is ≤500ms p95 while the shim's fetch abort is 1500ms and the hook config carries 'timeout':5 with unstated units (DESIGN.md:294, 59, 58); extension ≤1ms, SSE ≤50ms, and tailer 400ms budgets carry no [test] marker under a header that promises enforcement only 'where marked' (293, 295, 297, 299).

S9 [governance (guarantee wording vs qualifiers)]: Do the product guarantees overclaim relative to the design's own qualifiers? Verified evidence: G2's zero-config baseline vs K2's admission that the flagship Needs-You signal is heuristic without hooks (DESIGN.md:13, 312, 12); G3 'can never harm' vs the extension_error vector the doc itself names (14, 66); §11.4 'never calls an LLM' immediately qualified by Phase-2 AI summaries (272, 307); '(three) independent capture paths' vs K7's shared-process admission (54, 317).

S10 [substrate (identity/attribution derivation)]: Is identity/attribution fully specified? Verified evidence: how tail envelopes derive session_id and source_app from watched files is never stated (§3.3 lists roots and parsers only); the doc relies on cwd in line payloads while CC/PI slug formats are lossy (DESIGN.md:104 area, 72-75); sessions.git_branch and title have no documented population source; 'session8' display token is undefined (224).

S11 [termination (bounded work + unbounded disk surfaced)]: Does Argus bound its own work and growth? Verified evidence: retention is off by default with history as the product (DESIGN.md:153); the tailer's initial scan is window-limited to 30 days but full backfill is an explicit action (72, 286); the ingest queue is bounded at 10k with 503 (156); client buffers are capped at 1,000 rows (282); but DB growth is never surfaced or estimated anywhere.

S12 [failure-modes (installer safety/reversibility)]: Are the integration installers safe and reversible? The design specifies backup + idempotent marker-based merge + diff + confirm (§3.1) and quoted paths (12.9), but: settings.json may be concurrently rewritten by a RUNNING Claude Code process; the merge is not specified as atomic; the http-type hook probe is version-keyed but the failure semantics of native http hooks (timeout, blocking) are never stated (DESIGN.md:58, 60, 312-area).



