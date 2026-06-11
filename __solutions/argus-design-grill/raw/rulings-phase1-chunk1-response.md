[
  {
    "question_id": "B1",
    "status": "contested",
    "verdict_reason": "The core defect is proven: §6.1 is not total as written. The cited text shows `permission_decision` is consumed but not produced, heartbeat events make `working` permanently true for PI sessions, notification-triggered `needs_you` has no clearing predicate, and some no-liveness or stale-liveness sessions match no state between 60s and 5min. However, the recommended repair is materially refutable: synthesized decision rows blur raw events with derived state, an unconditional 30-minute expiry hides real waits, broad successor-clears are unsafe without logical ordering and scoping, and terminal/session-end priority plus in-flight long-running work remain underspecified.",
    "evidence_required": [
      "A normative status derivation model: level recomputation vs persisted transition semantics, including an explicit else/default state.",
      "A declared ACTIVITY_KINDS set and LAST_ACTIVITY selector that exclude heartbeat and define how terminal events interact with working/done priority.",
      "Explicit permission and notification resolution predicates ordered by per-session logical order, not arrival rowid.",
      "Verified hook payload samples showing whether PermissionRequest/PreToolUse/PostToolUse carry a stable call_id.",
      "Fixtures for denied permission, abandoned permission, notification clear, PI heartbeat idle, no-liveness gap, stale-liveness gap, and session_end recency."
    ],
    "unresolved_assumptions": [
      "PermissionRequest carries a correlatable call_id/tool_use_id.",
      "Heartbeat is stored as an event row rather than liveness side state.",
      "A stale-but-present liveness source is equivalent to no liveness source.",
      "Notification events have no correlation id and must clear by successor/session state."
    ],
    "rejected_alternatives": [
      "Fabricating `permission_decision` event rows: it corrupts the raw-source event log boundary.",
      "Unconditional 30-minute attention expiry: it contradicts the product's purpose of surfacing long waits.",
      "Arrival-order successor clearing: late tail backfill can clear newer live attention incorrectly.",
      "`any event` activity semantics: heartbeat and terminal events make idle/done behavior wrong."
    ],
    "spawned_questions": [
      {
        "question": "Should session status be a pure derived predicate over ordered history or a persisted transition machine with explicit stickiness rules?",
        "rationale": "The answer determines how unmatched predicate windows, terminal states, and late backfill behave.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B2",
    "status": "contested",
    "verdict_reason": "The original finding is settled: cross-path dedup and the money no-double-count guarantee are not enforceable from the written design. §5.3 depends on an absent side index table, `events` has no elected/dedup flag, offset-vs-uuid tail identity is undefined, PI key drift is conceded, and no declared fixture covers push+tail overlap. The branch remains contested because CC48's repair is not sound as specified: the ±120s fallback is order- and clock-dependent, can undercount real spend, does not handle push-after-tail demotion, lacks a rollup reconciliation contract, and cannot implement offset invalidation without source-file row identity.",
    "evidence_required": [
      "DDL for a first-class message/dedup index, including natural keys, elected row references, source file identity, and crash recovery behavior.",
      "A deterministic election rule evaluated symmetrically on push-first, tail-first, replay, and reread arrivals.",
      "A query contract for `/api/usage`, `/api/blocks`, sessions, and rollups that aggregates only elected usage.",
      "A recompute/decrement path for election flips and offset-id invalidation.",
      "Overlap fixtures covering push-first, tail-first, interleaved, dropped push, key drift, and whole-file reread."
    ],
    "unresolved_assumptions": [
      "PI tail rows carry usage and/or cost comparable to PI push rows.",
      "PI responseId/message ids are stable across versions.",
      "Usage-bearing transcript lines always carry stable uuids and never fall back to offsets.",
      "CC hook payloads include any assistant message id relevant to money dedup."
    ],
    "rejected_alternatives": [
      "The ±120s `(session_id, model)` fallback: it can suppress unrelated rows or miss true duplicates under skew.",
      "Push always wins: tail is explicitly required to gap-fill money when push is absent.",
      "Naive SUM over `events.cost_usd`: it has no way to distinguish elected from duplicate rows.",
      "Treating the absent side table as harmless DDL-sketch elision: it is the enforcement surface for the guarantee."
    ],
    "spawned_questions": [
      {
        "question": "Should usage-bearing rows without a stable natural key be quarantined from money totals by default?",
        "rationale": "That avoids double-counting at the cost of visible incompleteness instead of silent wrong totals.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B3",
    "status": "contested",
    "verdict_reason": "The evidence proves §7 is not self-contained: it delegates most 5h-block semantics to unversioned ccusage text, leaves `model_pricing.pattern` matching undefined, has no unknown-model behavior, and promises burn/projection without formulas. It is only partially falsifiable because the parity fixture tests one surface and its oracle is unpinned. CC48's fix is the right category but not settled: block timing, timezone, entry eligibility, ccusage version/pricing inputs, burn elapsed basis, longest-prefix pricing, unpriced aggregate semantics, and PI-reported costs remain unresolved.",
    "evidence_required": [
      "Pinned ccusage version, invocation flags, pricing snapshot, timezone, and committed expected output or vendored reference algorithm.",
      "Full block algorithm: event eligibility, timestamp source, UTC/local basis, boundary inclusivity, gap handling, current-block selection, and resets_at.",
      "Burn/projection formulas with elapsed basis and near-zero/idle guards, plus golden-value fixtures.",
      "Pricing lookup rules including provider scope, exact/variant handling, user pattern validation, and unknown-model behavior.",
      "Aggregate-level incompleteness markers for totals that include NULL or unpriced rows."
    ],
    "unresolved_assumptions": [
      "ccusage's actual block, burn, and gap semantics.",
      "Whether ccusage and Argus price from the same pinned table during verification.",
      "Whether `/api/blocks` includes PI-reported spend or only CC-computed spend.",
      "Whether the four usage buckets can represent all cache TTL/rate classes needed for parity."
    ],
    "rejected_alternatives": [
      "Unversioned reference to ccusage published semantics: it is a moving, external oracle.",
      "Longest-prefix model matching without exact variant safeguards: it can silently price `[1m]` or provider variants with the wrong row.",
      "A Status-only unpriced counter: SQL aggregates can still display incomplete totals as if complete.",
      "Burn based on an undefined elapsed interval: different plausible anchors produce materially different projections."
    ],
    "spawned_questions": [
      {
        "question": "Should G4 promise parity with latest ccusage or with a pinned ccusage version and pricing snapshot?",
        "rationale": "The former is not self-contained; the latter is falsifiable but weaker as a user-facing claim.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B4",
    "status": "contested",
    "verdict_reason": "The loopback/no-egress posture has real mechanisms, but the security/privacy conclusion is not settled. The evidence confirms the egress smoke is underdefined, default mutating endpoints are ungated, SSE query-token is a leak-prone exception, the scrubber is best-effort, and full capture is default. The panel materially conflicts on whether loopback plus user-owned machine is a sufficient boundary. CC48's fixes improve testability and mutator integrity, but they do not resolve read-side confidentiality, local-agent access to full captured content, DNS rebinding/Host validation, or the fact that a feature-pass egress smoke does not prove zero attempted outbound connections.",
    "evidence_required": [
      "An explicit threat model covering local processes, local agents, browser tabs, DNS rebinding, and remote tunnel use.",
      "A per-plane auth matrix for read, ingest, mutate, SSE, and health endpoints under token-off and token-on modes.",
      "Host and Origin validation behavior, especially for no-token loopback reads and mutating requests.",
      "An egress smoke that asserts zero attempted outbound connections, not only feature success under blocked egress.",
      "Server logging policy for `?token=` and documented redaction/scrubber scope."
    ],
    "unresolved_assumptions": [
      "All local processes on the user-owned machine are trusted readers of full prompt/tool-result content.",
      "Same-origin CORS is sufficient against browser-origin attacks.",
      "Emitters can receive ARGUS_TOKEN without breaking the fire-and-forget capture plane.",
      "The best-effort key-name scrubber meaningfully reduces secrets in free-form prompt/result bodies."
    ],
    "rejected_alternatives": [
      "Loopback-only publish as a complete confidentiality boundary: it does not distinguish trusted and untrusted local processes.",
      "Read-only default as a privacy mitigation: reads expose the sensitive content store.",
      "Feature checklist under egress block as proof of zero egress: it proves offline functionality, not absence of attempts.",
      "Treating `?token=` as harmless merely because it is documented."
    ],
    "spawned_questions": [
      {
        "question": "Should full-content read endpoints require a token by default when capture-on is enabled?",
        "rationale": "This is the central trade-off between zero-config agent readability and local confidentiality.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B5",
    "status": "contested",
    "verdict_reason": "The capture-plane inconsistencies are confirmed: PI '1:1 by name' fails for multiple subscribed events, several enum kinds have no producer, G3's byte-capped emitters lack an emitter-side step, and tailer backpressure transport is undefined. CC48's answer is directionally useful but not sufficient: its mapping table is incomplete, includes `tool_execution_end` without documentary support, asserts `thinking` production without evidence, leaves known tail line types unmapped, rewords byte-capping without fully resolving wire/storage semantics, and direct writer-queue enqueue can bypass validation, caps, and scrubbing unless the shared ingest pipeline is specified.",
    "evidence_required": [
      "A complete producer/consumer matrix for all 24 enum kinds across CC hooks, CC tail, PI extension, PI tail, and synthesized signals.",
      "A pinned PI event vocabulary or verified extension payload samples for every subscribed event.",
      "Explicit mappings for all parsed tail line types, including known-but-unmapped PI and CC lines.",
      "A per-path pipeline-stage spec showing where validate, normalize, scrub, cap, dedup, and enqueue execute.",
      "Defined request/body cap behavior: truncate vs reject, counters, and recovery expectations for dropped oversized push events.",
      "Tailer transport and backpressure contract, including pause/resume thresholds and queue depth/byte bounds."
    ],
    "unresolved_assumptions": [
      "PI exposes `tool_execution_end` or thinking-content events.",
      "Heartbeat is stored as a canonical event row rather than a liveness-only signal.",
      "The secrets scrubber and byte caps run below both HTTP ingest and tailer paths.",
      "Rejecting oversized CC hook bodies is acceptable despite the shim swallowing all errors."
    ],
    "rejected_alternatives": [
      "Implicit 'obvious rename' mapping: it is exactly what made the PI interface ambiguous.",
      "Exception-only mapping table while leaving the rest by name: it does not create an exhaustiveness guarantee.",
      "Direct tailer enqueue into the writer queue without shared ingest validation/capping/scrubbing.",
      "Declaring 'pipeline byte-capped' while leaving the envelope's wire/storage cap semantics ambiguous."
    ],
    "spawned_questions": [
      {
        "question": "Should verify.bat include generated exhaustiveness tests linking enum kinds, source mappings, parser unions, and status-machine consumers?",
        "rationale": "The same producerless-kind defect appears in status, timeline, and capture-plane semantics.",
        "stakes": "high"
      }
    ]
  },
  {
    "question_id": "B6",
    "status": "contested",
    "verdict_reason": "The evidence confirms §12.1 is overstated: tailer recovery only covers data present in files, while CC hook-only permission and notification events are lost during collector-down or backpressure windows. But CC48's amendment still overclaims. The written tail mappings do not recover lifecycle broadly, PI file-based usage/cost recovery is not established, automatic recovery is bounded by ARGUS_TAIL_WINDOW_DAYS with manual backfill beyond it, and Status last-push timestamps do not mark historical blind windows in session data. The honest correction needs a precise recoverable-kind taxonomy and a persistent gap marker, not just wording.",
    "evidence_required": [
      "A table of recoverable vs push-only kinds by source and path, grounded in §4.3 mappings.",
      "Verification of whether PI session JSONL contains usage/cost sufficient for file-based money recovery.",
      "A stated rule for whether the tail-only inferred needs_you heuristic also runs when hooks are installed but push events were missed.",
      "A persisted per-source gap-marker mechanism with window bounds, surfaced in Timeline/Status/API.",
      "Scope language for automatic recovery within ARGUS_TAIL_WINDOW_DAYS and manual recovery beyond it."
    ],
    "unresolved_assumptions": [
      "PI usage and cost are present in session files rather than only extension push.",
      "CC transcripts never record permission/notification prompts in recoverable form.",
      "PI's in-memory ring buffer flushes on shutdown or survives long enough to bridge outages.",
      "Live last-push timestamps are sufficient for users to understand historical data gaps."
    ],
    "rejected_alternatives": [
      "Claiming lifecycle is automatically gap-filled: the normative tail mappings do not produce lifecycle kinds.",
      "Claiming all usage is automatically recovered: the document establishes this for CC tail, not PI tail.",
      "Relying on Status last-push-event-at as historical gap disclosure: it is live health, not persisted provenance.",
      "Calling attention degradation accepted without distinguishing permission inference from notification loss."
    ],
    "spawned_questions": [
      {
        "question": "Should collector-down and backpressure windows create canonical `gap` events that qualify timelines, status derivation, and money totals?",
        "rationale": "Without durable gap markers, users cannot distinguish 'nothing happened' from 'Argus was blind'.",
        "stakes": "high"
      }
    ]
  }
]
