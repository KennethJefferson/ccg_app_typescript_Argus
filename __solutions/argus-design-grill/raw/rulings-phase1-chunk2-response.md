[
  {
    "question_id": "B7",
    "status": "contested",
    "verdict_reason": "The evidence settles the core question: the live-update contract is not complete for session state. DESIGN.md puts argus.session on the SSE stream while defining resume only in events.rowid terms, yet session transitions can be produced by the 5s sweep with no events row. Pruning and slow-client behavior are also undefined. However, the recommended fix is not settled: the panel conflicts on whether snapshot-on-reconnect plus hello.reset is sufficient, and the skeptic validly identifies unresolved ordering, EventSource reconnect, non-event frame id, stale ?since, and snapshot/session-version merge semantics. The branch cannot close merely by saying session state is snapshot-consistent.",
    "evidence_required": [
      "A normative §8 client/server reconnect algorithm covering native EventSource or explicitly disabling native auto-reconnect.",
      "Precise SSE id rules for argus.event, argus.session, and argus.hello.",
      "Snapshot atomicity and ordering rules, including how buffered argus.session frames merge with snapshot rows.",
      "Stale cursor behavior for both Last-Event-ID and ?since after pruning.",
      "Slow-client policy with buffer size, close reason, retry/backoff behavior, and testable limits."
    ],
    "unresolved_assumptions": [
      "That /api/snapshot plus max rowid is sufficient to order session state against live argus.session frames.",
      "That clients can reliably refetch snapshot before applying resumed EventSource frames.",
      "That session frames are either id-less or harmless if they share the latest rowid.",
      "That a 1MB send buffer will not cause reconnect livelock during replay bursts."
    ],
    "rejected_alternatives": [
      "Resolved as complete: rejected because argus.session has no replayable rowid contract and prune/slow-client behavior is absent.",
      "Resolved by CC48 as written: rejected because the proposed contract omits ordering/version and EventSource mechanics.",
      "Require a session-event log: rejected as not proven necessary; snapshot consistency may work if precisely specified."
    ],
    "spawned_questions": [
      {
        "question": "Should session rows expose status_changed_at or a monotonic session_version in both snapshot and argus.session frames?",
        "rationale": "A per-session ordering token would resolve snapshot/live merge ambiguity.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B8",
    "status": "contested",
    "verdict_reason": "The budget numbers are partly coherent but not actually auditable as written. The 500ms p95 shim target and 1500ms abort can coexist as target versus tail cap, and timeout:5 is plausibly seconds by internal consistency. But that unit is unstated, several §13 numbers are unmarked under a header that limits enforcement to marked tests, verify.bat's inventory omits the claimed §13 tests, and marked items lack protocols, datasets, sample sizes, and environments. The panel conflicts on how much this is wording versus enforcement failure, so the branch remains contested.",
    "evidence_required": [
      "A single authoritative verify.bat test inventory matching every [test] marker.",
      "Explicit timeout units and expiry semantics for command hooks, plus a separate statement for native http hooks.",
      "Per-budget enforcement labels such as test, config-pinned, observed, assumption, or target.",
      "Measurement protocols for p95 shim time, ingest throughput, Playwright paint, and 1M-row DB queries.",
      "Pinned datasets and environment assumptions for every performance test."
    ],
    "unresolved_assumptions": [
      "That timeout:5 is seconds and actually kills or bounds async hook work.",
      "That [test] markers imply tests that verify.bat does not list.",
      "That unmarked budgets are intended as unenforced targets rather than accidental omissions.",
      "That the 1M-row query target will pass with the stated indexes."
    ],
    "rejected_alternatives": [
      "Resolved as coherent and enforced: rejected because enforcement inventory and protocols are missing.",
      "Resolved as incoherent solely due to 500ms versus 1500ms: rejected because p95 target and abort ceiling are compatible.",
      "CC48's binary [test] or design-target relabel: rejected as too coarse for config-pinned, observed, and assumption lines."
    ],
    "spawned_questions": [
      {
        "question": "Should verify.bat split into fast smoke tests and slower benchmark tests?",
        "rationale": "The proposed ingest, Playwright, and 1M-row fixtures likely exceed a normal smoke-test budget.",
        "stakes": "med"
      }
    ]
  },
  {
    "question_id": "B9",
    "status": "contested",
    "verdict_reason": "The evidence confirms product wording overclaims relative to the design's own qualifiers: zero-config attention is heuristic, G3's 'never harm' has named failure vectors, 'never calls an LLM' is contradicted by Phase 2, and 'independent capture paths' share one process and one ingest endpoint. But the panel conflicts on severity. Some issues are wording-local, yet others affect behavior or enforcement: inferred and confirmed needs_you share status/sort treatment, extension failure containment is not fully specified, and gap-fill is not symmetric. CC48's wording-only fix is therefore insufficient as a complete ruling.",
    "evidence_required": [
      "Rewritten G1/G2 language distinguishing confirmed versus inferred attention and conditional PI liveness.",
      "A G3 containment matrix listing runtime, install-time, load-time, async rejection, byte cap, and egress risks with tests where applicable.",
      "Canonical v1/Phase-2 wording for no-LLM and zero-egress claims across G3, §11.2, and §11.4.",
      "A corrected capture-path claim distinguishing source independence from shared collector failure domain.",
      "Explicit gap-fill scope: which data is durable in files and which push-only signals can be lost."
    ],
    "unresolved_assumptions": [
      "That a hollow inferred marker is enough when inferred needs_you still sorts with confirmed needs_you.",
      "That try/catch in handler bodies covers all PI extension failure modes.",
      "That Phase-2 AI summaries can coexist with current zero-egress/no-LLM guarantees without architectural changes.",
      "That 'mutually gap-filling' is accurate for data only present on push paths."
    ],
    "rejected_alternatives": [
      "Resolved as mere wording defects: rejected because some qualifiers affect displayed state, sorting, failure recovery, and egress architecture.",
      "Resolved as architecture failure across all four pairs: rejected because several contradictions can be fixed by scoped wording and cross-references.",
      "CC48's independent-to-mutually-gap-filling edit: rejected because the sentence already says mutually gap-filling and that phrase itself needs scoping."
    ],
    "spawned_questions": [
      {
        "question": "Should inferred needs_you be counted and sorted separately from confirmed needs_you?",
        "rationale": "Current wording fixes do not change false-positive impact on the flagship attention-first view.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B10",
    "status": "contested",
    "verdict_reason": "The premise is confirmed: identity and attribution are not fully specified. The envelope schema says what fields exist, and CC hook identity is documented, but tailer derivation for session_id/source_app/cwd, PI push identity, title/git_branch population, session8, pid-to-session liveness joins, and parent_agent_id producers are missing. The recommended identity table is the right direction but rests on undocumented field assumptions such as transcript stem semantics, per-line sessionId/cwd/gitBranch, PI header id/cwd, and setSessionName. It also mishandles subagent files and mismatch policy. The branch remains contested pending artifact-backed identity rules.",
    "evidence_required": [
      "A per-artifact identity matrix for CC main transcripts, CC subagent files, meta.json, sessions/<pid>.json, tasks/<sessionId>, PI session files, pi-telemetry files, CC hooks, and PI extension events.",
      "Verbatim sample payloads/files from the installed CC and PI versions proving each source field.",
      "A cross-path invariant test showing push session_id equals tail-derived session_id for the same logical session.",
      "Dedicated mismatch policy with winning source, counter, and UI surfacing.",
      "Rules for title, git_branch, session8, parent_agent_id, source_app normalization, and pid-to-session joins."
    ],
    "unresolved_assumptions": [
      "That transcript filename stems are session ids for every watched file class.",
      "That CC transcript lines carry sessionId, cwd, and gitBranch consistently.",
      "That PI session headers carry id and cwd.",
      "That source_app leaf names are stable and collision-free enough for grouping.",
      "That subagent and liveness sidecars can be joined to sessions without additional metadata."
    ],
    "rejected_alternatives": [
      "Resolved as fully specified: rejected because only schema and CC hook identity are specified, not per-path derivation.",
      "Resolved by CC48's table: rejected because its core field sources are not evidenced in DESIGN.md and it omits several identity-bearing artifact classes.",
      "Use source_app leaf as canonical identity key: rejected because the design itself calls it a display grouping key and full cwd is available."
    ],
    "spawned_questions": [
      {
        "question": "Should canonical project identity be normalized full cwd while source_app remains display-only?",
        "rationale": "Leaf-only grouping can collide, split on case/separator variants, and diverge across push and tail.",
        "stakes": "med"
      }
    ]
  },
  {
    "question_id": "B11",
    "status": "contested",
    "verdict_reason": "Argus bounds many work paths, but the claim 'bounded-by-design except disk' is too broad. The design has explicit count/time bounds for queues, batches, tail window, and UI buffers, and retention-off is clearly intentional. But several resource bounds are in the wrong units or absent: queue bytes, SSE replay depth, tailer watch-set lifecycle, reader-side max line size, daily VACUUM INTO cost and storage multiplier, 5s sweep working set, prune scope, and disk-exhaustion behavior. The branch evidence is also wrong that DB size is never surfaced: Status already lists DB size. The right conclusion is contested: retention-off is deliberate, but growth and some work bounds are underdesigned.",
    "evidence_required": [
      "Volume-level Status metrics covering DB, WAL, backups, backup age/success, events/day, and projection to the 1M-row tested point.",
      "Byte-denominated queue and event payload bounds, plus tests using capped-size events.",
      "SSE replay depth or reset/snapshot contract for stale cursors and full-history resumes.",
      "Tailer watch admission, eviction, re-admission, watched-count budget, and max-line-size policy.",
      "A §12 disk-exhaustion failure mode covering SQLITE_FULL, backup failure, prune limits, and user-visible recovery.",
      "A prune-scope table for events, side indexes, tail_state, agents, tasks, rollups, WAL, and backups."
    ],
    "unresolved_assumptions": [
      "That count bounds imply memory bounds despite byte-capped payloads.",
      "That DB size alone represents volume footprint despite keep-7 backups.",
      "That the 30-day tail window bounds ongoing watch work rather than only admission.",
      "That all-time SSE replay is acceptable under retention-off defaults.",
      "That the 5s sweep scans a bounded set of sessions."
    ],
    "rejected_alternatives": [
      "Resolved as bounded except disk: rejected because several work paths lack byte, replay, file-count, or working-set bounds.",
      "Resolved as unbounded everywhere: rejected because many pipeline stages do have explicit count/time caps and shed behavior.",
      "CC48's DB-size plus growth/month fix: rejected because DB size already exists and volume footprint must include WAL and backups."
    ],
    "spawned_questions": [
      {
        "question": "What is the intended terminal behavior when argus-data approaches full disk?",
        "rationale": "Retention-off is deliberate, but a deliberate unbounded axis still needs failure semantics and user-facing recovery.",
        "stakes": "high"
      }
    ]
  }
]
