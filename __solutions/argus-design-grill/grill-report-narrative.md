# ARGUS Design v1 — Audit Report (Grill Synthesis)

**Subject:** `__solutions/argus/design/DESIGN.md` (ARGUS — observability deck for local Claude Code + PI agents)
**Method:** `/grill-team-CCworkflow` — a Claude persona panel (architect / skeptic / scout / implementer) grills the design one branch at a time; an external model (**55 / Codex-GPT-5.5**, via the PI team-bridge) casts every verdict. Branch closure is mechanical — no branch closes without a linked 55 ruling.
**Scope:** 13 branches, round 1. Date: 2026-06-10. Bridge run `01KTR9EKNY4ZCBCAHZG9XCFHE7`.
**Provenance note:** the run survived a mid-session crash (Windows Update) and was reconstructed from durable artifacts; 12 panelist files that improvised their own JSON shape were mechanically normalized (originals preserved). The machine-readable record is `grill-report.md` + `tree.json`.

---

## Headline

**All 13 branches came back `contested`.** Read that correctly: contested does **not** mean the design is wrong. Across all 13, 55's verdict has the same shape —

> *"The defect the branch alleges is **confirmed**. The design's instinct is right. But the proposed fix is **not yet sufficient/implementable as written** — here is precisely what evidence would settle it."*

So the design is directionally sound and unusually well-researched, but it carries **13 underspecified contracts** that would each bite during implementation. This audit is a defect map with 55's `evidence_required` list as the fix-spec for each. None is fatal; all are addressable in-document. v2 (shipped alongside this report) folds the confirmed fixes in.

The recurring root cause is one pattern, repeated in different subsystems: **the design names a mechanism and a guarantee, but leaves the contract between them implicit** — an enum kind with no producer, a guarantee with a named counter-example, a dedup table referenced but never declared, an authority claim the auth model can't mechanically enforce.

---

## The 13 findings

Each: what the branch challenged → what 55 confirmed → the fix 55 demanded. Severity is mine, reading 55's verdict.

### B1 — Session status machine is not total · **HIGH**
**Confirmed defect cluster.** §6.1's state machine has four holes: (1) `permission_decision` clears `needs_you` but no source mapping ever *produces* it — a denied/abandoned permission pins `needs_you` forever; (2) the PI 30s heartbeat makes "any event in last 60s" permanently true, so `idle` is unreachable; (3) notification-triggered `needs_you` has no exit condition; (4) a no-liveness session whose last event isn't stop/turn_end falls into no defined state between 60s and 5min.
**55's fix-spec:** a normative derivation model (level-recompute vs persisted-transition) with an explicit else/default state; an `ACTIVITY_KINDS` set that *excludes heartbeat*; permission/notification resolution predicates ordered by per-session **logical** order (not arrival rowid — late tail backfill must not clear newer live attention); fixtures for every edge (denied, abandoned, heartbeat-idle, no-liveness gap, stale-liveness gap). 55 explicitly **rejected** the tempting fix of fabricating `permission_decision` rows (corrupts the raw-event boundary) and an unconditional 30-min attention expiry (defeats the whole "surface long waits" purpose).
**Spawned:** is status a pure derived predicate over ordered history, or a persisted transition machine with stickiness?

### B2 — Cross-path dedup & "money never double-counts" not enforceable · **HIGH**
**Settled.** §5.3's enrichment UPSERT depends on "a side index table" that the §5.1 DDL never declares; `events` has no elected/dedup flag; tail `event_id` uuid-vs-offset selection is undefined; PI key drift is conceded; no fixture exercises push+tail overlap. The guarantee has no enforcement surface.
**55's fix-spec:** a first-class dedup-index table in the DDL (natural keys, elected-row refs, source-file identity, crash recovery); a **deterministic election rule** evaluated symmetrically across push-first / tail-first / replay / reread; a query contract so `/api/usage`, `/api/blocks`, rollups aggregate **only elected rows**; a recompute/decrement path for election flips. 55 **rejected** the ±120s `(session_id, model)` fallback from the recommended answer as order- and clock-dependent.
**Spawned:** should usage-bearing rows without a stable natural key be **quarantined from money totals** by default (visible incompleteness beats silent wrong totals)?

### B3 — Cost engine not self-contained / not falsifiable · **HIGH**
**Proven.** §7 delegates most 5h-block semantics to "ccusage's published semantics" — an unversioned external oracle; `model_pricing.pattern` matching is undefined with no unknown-model behavior; burn/projection are promised with no formula. The parity fixture tests one surface against an unpinned oracle.
**55's fix-spec:** pin ccusage version + flags + pricing snapshot + timezone + committed expected output (or vendor the algorithm); a full in-doc block algorithm (eligibility, timestamp source, UTC/local, boundary inclusivity, gap handling, current-block selection, resets_at); burn/projection formulas with elapsed basis + idle guards + golden fixtures; pricing lookup with exact-match-then-longest-prefix **with variant safeguards** (don't silently mis-price `[1m]`); aggregate-level "incomplete" markers when totals include unpriced rows.
**Spawned:** should G4 promise parity with *latest* ccusage or a *pinned* version? (self-contained but a weaker user claim)

### B4 — Security/privacy posture doesn't fully hold · **HIGH**
**Mechanisms real, conclusion not settled.** The egress smoke's acceptance is circular ("all features pass"); mutating endpoints (PUT /pricing, POST /prune) are ungated by default (token-off); `?token=` on SSE is leak-prone; the scrubber is best-effort; full content capture is default-on. The panel **materially conflicts** on whether "loopback + user-owned machine" is a sufficient boundary — and 55 did not paper over that.
**55's fix-spec:** an explicit threat model (local processes, **local agents**, browser tabs, DNS rebinding, remote tunnel); a per-plane auth matrix (read/ingest/mutate/SSE/health × token-on/off); Host+Origin validation; an egress smoke that asserts **zero attempted outbound connections**, not just feature-success-under-block; a logging/redaction policy for `?token=`. 55 **rejected** "read-only default = privacy" (reads expose the sensitive content store) and "feature-pass under egress block = zero egress" (proves offline function, not absence of attempts).
**Spawned:** should full-content **read** endpoints require a token by default when capture-on is enabled? (the central zero-config-readability ↔ confidentiality trade)

### B5 — Capture-plane interfaces internally inconsistent · **HIGH**
**Confirmed.** PI "1:1 by name" fails for several subscribed events (`tool_call`/`tool_result`/`model_select`/`session_shutdown` ≠ enum `tool_start`/`tool_end`/`model_change`/`session_end`); enum kinds `thinking` and `branch_nav` have no producer while the PI parser ingests `branchSummary`; G3's "byte-capped emitters" have no emitter-side truncation step; the tailer's backpressure transport (HTTP 503 vs direct queue) is undefined.
**55's fix-spec:** a complete **producer/consumer matrix for all 24 enum kinds** across CC-hooks/CC-tail/PI-ext/PI-tail/synthesized; a pinned PI event vocabulary (or verified payload samples); explicit mappings for every parsed tail line type; a per-path pipeline-stage spec showing *where* validate/normalize/scrub/cap/dedup/enqueue run; defined oversized-body behavior (truncate vs reject + counters). 55 flagged that the recommended "tailer enqueues directly into the writer queue" would **bypass validation/caps/scrubbing** unless the shared pipeline is specified.
**Spawned:** should verify.bat include **generated exhaustiveness tests** linking enum kinds ↔ mappings ↔ parser unions ↔ status consumers? (the producerless-kind defect recurs in B1, B5, and timelines)

### B6 — "Gap-fill is automatic, not manual" is overstated · **HIGH**
**Confirmed overstatement.** Tailer recovery only covers file-resident data; CC hook-only kinds (`permission_request`, `notification`) have no file representation, so they're permanently lost in a collector-down window. And CC48's own amendment still overclaims: tail mappings don't recover lifecycle broadly, PI file-based money recovery isn't established, auto-recovery is bounded by `ARGUS_TAIL_WINDOW_DAYS`, and live last-push timestamps don't mark *historical* blind windows.
**55's fix-spec:** a recoverable-vs-push-only **kind taxonomy by source and path**; verify whether PI session JSONL carries usage/cost for money recovery; a rule for whether the inferred-needs_you heuristic also runs when hooks are installed but push was missed; a **persisted per-source gap-marker** surfaced in Timeline/Status/API; scope language for auto (within window) vs manual (beyond) recovery.
**Spawned:** should collector-down/backpressure windows create canonical `gap` events that qualify timelines, status, and money totals? (so users can tell "nothing happened" from "Argus was blind")

### B7 — Live-update contract incomplete for session state · **HIGH**
**Settled.** `argus.session` SSE frames originate from the 5s sweep, are not events-table rows, and so can't be replayed via rowid `Last-Event-ID`; pruning invalidates client cursors; no slow-client policy beyond a ≤16-client budget. The skeptic validly surfaced unresolved ordering, native-EventSource reconnect, non-event-frame id, stale `?since`, and snapshot/session-version merge — so the "just refetch snapshot" fix isn't sufficient as written.
**55's fix-spec:** a normative §8 reconnect algorithm (covering native EventSource auto-reconnect or explicitly disabling it); precise SSE id rules for `argus.event`/`argus.session`/`argus.hello`; snapshot atomicity + how buffered session frames merge with snapshot rows; stale-cursor behavior after pruning; a slow-client policy with testable buffer/close/backoff limits.
**Spawned:** should session rows expose `status_changed_at` or a monotonic `session_version` in **both** snapshot and frames, to resolve merge ambiguity?

### B8 — Performance budgets not auditable as written · **MED**
**Partly coherent, not auditable.** The 500ms-p95 shim target and 1500ms abort *can* coexist (target vs tail-cap), and `timeout:5` is plausibly seconds by internal consistency — but the unit is **unstated**, several §13 numbers are unmarked under a header that enforces only "where marked," and verify.bat's actual inventory omits the claimed §13 tests.
**55's fix-spec:** one authoritative verify.bat inventory matching every `[test]` marker; explicit timeout units + expiry semantics (command hooks separately from native http); per-budget enforcement labels (test / config-pinned / observed / assumption / target) — not CC48's coarse binary `[test]`-or-"design target"; measurement protocols (p95 shim, ingest throughput, Playwright paint, 1M-row queries) with pinned datasets + environment.
**Spawned:** should verify.bat split fast smoke vs slow benchmark tests? (1M-row + Playwright + ingest fixtures bust a smoke budget)

### B9 — Product guarantees overclaim vs the design's own qualifiers · **HIGH**
**Confirmed, and not merely cosmetic.** G2 "zero-config" vs the admission that flagship `needs_you` is heuristic without hooks; G3 "can never harm" vs the named `extension_error` vector; §11.4 "never calls an LLM" vs Phase-2 AI summaries; "(three) independent capture paths" vs the shared-process/shared-ingest reality. 55 split the difference on severity: some are wording-local, but others **affect behavior** — inferred and confirmed `needs_you` share status + sort treatment, extension failure containment isn't fully specified, gap-fill isn't symmetric. So CC48's "wording-only fix" is insufficient.
**55's fix-spec:** rewrite G1/G2 to distinguish confirmed vs inferred attention and conditional PI liveness; a G3 **containment matrix** (runtime / install-time / load-time / async-rejection / byte-cap / egress risks, with tests); canonical v1-vs-Phase-2 wording for no-LLM/zero-egress across G3+§11.2+§11.4; a capture-path claim that distinguishes *source* independence from *shared collector* failure domain.
**Spawned:** should inferred `needs_you` be **counted and sorted separately** from confirmed? (wording alone doesn't change false-positive impact on the flagship view)

### B10 — Identity/attribution not fully specified · **MED**
**Premise confirmed.** The envelope says *what* fields exist and CC hook identity is documented, but tailer derivation for `session_id`/`source_app`/`cwd`, PI push identity, `title`/`git_branch` population, `session8`, pid→session liveness joins, and `parent_agent_id` producers are all missing. The recommended identity table rests on undocumented field assumptions (transcript-stem semantics, per-line sessionId/cwd/gitBranch, PI header id, setSessionName) and mishandles subagent files + mismatch policy.
**55's fix-spec:** a **per-artifact identity matrix** (CC main transcripts, CC subagent files, meta.json, sessions/<pid>.json, tasks/<sessionId>, PI session files, pi-telemetry, CC hooks, PI ext) backed by **verbatim sample payloads** from the installed versions; a cross-path invariant test (push session_id == tail-derived session_id); a mismatch policy (winning source + counter + UI surface); rules for title/git_branch/session8/parent_agent_id/source_app-normalization/pid-joins.
**Spawned:** should canonical project identity be **normalized full cwd** (with `source_app` display-only)? (leaf-only grouping collides + splits on case/separator)

### B11 — "Bounded-by-design except disk" is too broad · **HIGH**
**Half-right.** Real count/time bounds exist (queues, batches, tail window, UI buffers) and retention-off is deliberate — but several bounds are in the **wrong units or absent**: queue *bytes*, SSE replay depth, tailer watch-set lifecycle, reader-side max line size, daily `VACUUM INTO` cost + storage doubling, 5s-sweep working set, prune scope, and disk-exhaustion behavior. (One nit: the branch claimed DB size is never surfaced — false, Status already lists it.)
**55's fix-spec:** volume-level Status metrics (DB + WAL + backups + backup age/success + events/day + projection to the 1M-row point); **byte-denominated** queue + payload bounds with capped-event tests; an SSE replay-depth / reset contract for stale cursors + full-history resumes; tailer watch admission/eviction/budget/max-line-size; a §12 **disk-exhaustion failure mode** (SQLITE_FULL, backup failure, prune limits, user-visible recovery); a prune-scope table (events / side indexes / tail_state / agents / tasks / rollups / WAL / backups).
**Spawned:** what is the intended terminal behavior when `argus-data` approaches full disk? (a deliberately-unbounded axis still needs failure semantics)

### B12 — Installers not fully safe/reversible · **HIGH**
**Settled.** Consent + backup + marker-merge + diff-confirm + quoted paths are specified, but write **atomicity**, lost-update protection, running-CC behavior, native http-hook failure semantics, PI unload semantics, and installer tests are not. 55 is directionally with CC48 on atomic writes / running-process caution / shim-default+http-opt-in / roundtrip tests, but flags material omissions: atomic rename **doesn't prevent stale-base overwrites** without a compare-and-swap recheck against the bytes shown in the diff (the diff-confirm window is TOCTOU-open); marker matching must be **port-agnostic and parsed** (not string-grep); the written command example may be **launch-broken** without an explicit node launcher; PI reversibility is lifecycle-bounded (file delete ≠ unload in a live session).
**55's fix-spec:** revised §3.1/§12 install spec (same-dir temp write → flush → atomic rename → **pre-rename base re-verification**, bounded Windows retry); a behavioral collector-down test for native CC http hooks (timeout/blocking/retry/user-visible error) — until it exists, **http mode stays opt-in**; a parsed marker-removal spec (command + http entries, port-agnostic `/api/ingest/cc` match, container pruning); fixture tests (coexistence, idempotence, uninstall restoration, custom ports, malformed-JSON abort, **concurrent-mutation CAS abort**, kill-mid-write recovery, explicit node-command quoting, shim↔http transitions); PI installer atomic copy/delete + live-session load/unload semantics. 55 **rejected** restoring backups on uninstall (clobbers post-install edits) — reverse by marker instead.
**Spawned (×3):** native http hooks in v1 or defer until a behavioral test exists? · what exact hook-array schema does each CC version require? · how does the PI uninstaller define "complete" for a running session?

### B13 — No enforceable authority matrix · **HIGH**
**Premise valid, recommended fix not yet implementable.** ARGUS explicitly limits *its* authority over agents and treats installers/teardown as user actions — but it never defines an enforceable authority matrix across human / local agents / UI / API clients / hooks / PI extension. And CC48's proposed §8.1 is **internally inconsistent with §8's own auth model**: `ARGUS_TOKEN` is optional, off by default, and when on it gates *all* non-healthz endpoints with **one shared token — including ingest**. That single shared bearer cannot mechanically deliver "human-only mutations / agents GET-only / emitters append-only" without scopes or exceptions. On a single-user host, an agent with filesystem access can read `.env` anyway — so "agents aren't given the token" doesn't hold.
**55's fix-spec:** a real authority section (principals × allowed decisions × endpoints × enforcement); a reconciled **token-off rule** (do mutators refuse with no token, or stay loopback-open by design?); a credential design that doesn't collapse operator/agent/UI/emitter into one secret **— or an explicit statement that ARGUS is a single-user loopback/perimeter-trust tool**; a defined ingest-auth story when the token is set (do emitters carry it? append-only token? ingest exempt?); browser token acquisition/storage rules; a policy for spoofed/synthetic ingest events.
**Spawned (×3):** should mutating endpoints refuse when `ARGUS_TOKEN` is unset? · should ingest use an append-only credential distinct from the admin token? · **is ARGUS intentionally a single-user perimeter-trust tool rather than a per-actor authorization system?** (if yes, say so and scope local agents as trusted/out-of-scope)

---

## Cross-cutting themes (what the 13 add up to)

1. **Totality / exhaustiveness.** B1, B5, B6, B10 are all the same disease: a set (states, enum kinds, recoverable kinds, identity sources) is defined but not proven *complete and producer-backed*. 55's repeated remedy is a **matrix + a generated exhaustiveness test** — make the gaps fail CI, don't trust prose.

2. **The money path needs a spine.** B2 + B3 + (B6's money-recovery + B11's growth) converge: cost/usage correctness is the product's trust claim (G4) but rests on an undeclared dedup table, an unpinned external oracle, and unmarked recovery. **Election (which row counts) is the missing primitive.** Quarantine-by-default for unkeyed usage is the honest posture.

3. **The trust model is asserted, not enforced.** B4 + B9 + B13: the design *claims* boundaries (zero-egress, never-harm, authority separation) that its mechanisms can't currently guarantee. 55's consistent ask is **either build the enforcement or honestly downgrade the claim to "single-user loopback perimeter trust" and say so.** This is the one place the design must make a values decision, not just add a paragraph.

4. **Operational mechanics under-specified.** B7 (reconnect), B8 (what's actually tested), B12 (atomic install) — the "how it behaves under stress/restart/concurrency" layer. All cheaply fixable, all currently hope-not-mechanism.

---

## Status of the audit

- **Round 1: complete.** 13/13 branches ruled by 55, every ruling schema-valid and citation-checked.
- **Final verdicts: not reached.** Contested-with-rounds-remaining means each branch is eligible for one more grilling round (round 2) before a final resolved/won't-fix. Paused here by request.
- **17 follow-up questions** are spawned and queued (listed per-branch above) but not yet grilled.
- To resume: `resume-driver.mts` replays state from durable artifacts; round 2 would re-grill the 13 against 55's `evidence_required` (now answered by **DESIGN v2**), and most should resolve.

**Bottom line for the build decision:** the gap is real (research), the architecture is sound (design), and the audit found **zero architecture-killers** — 13 specification gaps, all addressable, now folded into v2. If you build, the four themes above are the must-nail-first list; B2/B3 (money spine) and B13 (trust model) are the two that need a *decision* before code, not just more detail.
