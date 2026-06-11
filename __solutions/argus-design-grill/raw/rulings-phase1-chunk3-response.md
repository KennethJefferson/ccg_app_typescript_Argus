[
  {
    "question_id": "B12",
    "status": "contested",
    "verdict_reason": "The evidence settles that the installers are not fully safe and reversible as written: consent, backup, marker merge, diff-confirm, and quoted paths are specified at DESIGN.md:61, but write atomicity, lost-update protection, running-CC behavior, native http-hook failure semantics, PI unload semantics, and installer tests are not. CC48 is directionally right on atomic writes, running-process caution, shim-default/http-opt-in, and roundtrip tests, but panelists identify material omissions in the recommendation: atomic rename does not prevent stale-base overwrites without a compare-and-swap recheck; marker matching must be port-agnostic and parsed; the written command example may be launch-broken without an explicit node launcher; and PI reversibility is lifecycle-bounded. Because several panelists refute parts of CC48's answer and the recommended fix is incomplete, the branch remains contested rather than resolved.",
    "evidence_required": [
      "A revised DESIGN.md §3.1/§12 installer spec stating same-directory temp write, flush, atomic rename, bounded Windows retry/failure handling, and pre-rename base re-verification against the bytes used for the displayed diff.",
      "A documented or behavioral collector-down test for native CC http hooks covering timeout, blocking, retry, and user-visible error behavior; until then http mode must be explicitly opt-in or otherwise justified.",
      "A parsed marker-removal spec covering command and http entries, port-agnostic /api/ingest/cc matching, mode switches, and container pruning rules.",
      "Installer fixture tests for coexistence, idempotence, uninstall restoration, custom ports, malformed JSON abort, concurrent mutation CAS abort, kill-mid-write recovery, explicit node command quoting, and shim/http mode transitions.",
      "PI installer/uninstaller behavior covering atomic copy/delete, overwrite confirmation, and live-session load/unload semantics."
    ],
    "unresolved_assumptions": [
      "Whether a running Claude Code process rewrites ~/.claude/settings.json from memory.",
      "Whether native http hooks are fire-and-forget and non-blocking when the collector is down.",
      "The exact per-version structure of Claude Code hook arrays beyond the inner entry object.",
      "Whether hook scopes outside ~/.claude/settings.json must be installed or cleaned up.",
      "Whether PI extensions hot-load or unload during an already-running PI session."
    ],
    "rejected_alternatives": [
      "Treating the current design as safe because it has backup, diff, and markers: rejected because those do not specify write mechanics or prevent stale-base overwrites.",
      "Relying on refuse-if-running alone: rejected because the diff-confirm window is TOCTOU-open and the liveness signal is advisory.",
      "Restoring backups on uninstall: rejected because it would clobber post-install user or tool edits.",
      "Keeping native http as automatic default on version support alone: rejected because version support proves schema acceptance, not failure behavior.",
      "Accepting a simple install-uninstall roundtrip as sufficient: rejected because it misses runtime launch correctness, races, custom ports, and PI lifecycle."
    ],
    "spawned_questions": [
      {
        "question": "Should ARGUS support native CC http hooks in v1, or defer them until a behavioral compatibility test exists?",
        "rationale": "The value is small spawn-cost reduction, while the failure semantics are central to G3.",
        "stakes": "med"
      },
      {
        "question": "What exact hook schema does each supported Claude Code version require?",
        "rationale": "The installer cannot safely merge or test settings.json without pinning the enclosing hook-array structure.",
        "stakes": "high"
      },
      {
        "question": "How should PI installer messaging define uninstall completion for already-running sessions?",
        "rationale": "File deletion may not unload in-process extension code until a new session.",
        "stakes": "med"
      }
    ]
  },
  {
    "question_id": "B13",
    "status": "contested",
    "verdict_reason": "The evidence confirms that ARGUS explicitly limits Argus-over-agent authority, and host-side installers/teardown are described as user actions, but it does not define an enforceable authority matrix between human, local agents, UI, API clients, hooks, and PI extension code. CC48's proposed §8.1 is the right shape as a fix, but it overclaims the current design and is internally inconsistent with DESIGN.md:213: ARGUS_TOKEN is optional, off by default, and when enabled gates all non-healthz endpoints with one shared token, including ingest. That cannot mechanically enforce human-only mutations, agents GET-only, and emitters append-only unless the auth model changes or exceptions/scopes are added. The branch is therefore contested: the premise is largely valid for the HTTP authority plane, while the recommended answer is not yet implementable as stated.",
    "evidence_required": [
      "A real authority section defining principals, allowed decisions, endpoints, and enforcement mechanisms.",
      "A reconciled auth rule for token-off behavior: whether mutators refuse when no token exists, remain loopback-open by design, or use another gate.",
      "A token/credential design that does not collapse operator, agent, UI, and emitter authority into one shared bearer secret, or an explicit statement that ARGUS only has a loopback/perimeter trust model.",
      "A defined ingest authentication story when ARGUS_TOKEN is set, including whether hooks/extensions carry a token, use an append-only token, or ingest is exempt.",
      "Browser token acquisition/storage rules, including the SSE query-token exception and leakage risks.",
      "A stated policy for spoofed or synthetic ingest events and whether source/session identity is asserted or authenticated."
    ],
    "unresolved_assumptions": [
      "Whether agents are intended to be unable to read .env or container environment values on this single-user host.",
      "Whether POST /api/admin/prune is always gated or only gated when ARGUS_TOKEN is set.",
      "Whether /api/ingest generic third-agent traffic is controlled by ARGUS_DEMO or always accepted.",
      "How UI mutating calls authenticate when the token is enabled.",
      "Whether any CSRF or Origin protection exists beyond same-origin CORS.",
      "Who is authorized to run installers with --yes or edit .env runtime policy."
    ],
    "rejected_alternatives": [
      "Accepting CC48's matrix as already explicit: rejected because no §8.1 exists and the current text has only an optional shared token.",
      "Treating ARGUS_TOKEN as per-principal authorization: rejected because the design defines one shared token for all non-healthz endpoints.",
      "Claiming agents are GET-only by enforcement: rejected because the shipped default token-off loopback API leaves mutators reachable to any local caller.",
      "Claiming emitters are append-only by server construction: rejected because the shipped emitter code only chooses ingest; HTTP clients are not confined without credentials or roles.",
      "Adding accounts as the only fix: rejected because the design can choose an honest single-user perimeter model, but it must state that and reconcile mutating endpoints."
    ],
    "spawned_questions": [
      {
        "question": "Should v1 make mutating endpoints refuse when ARGUS_TOKEN is unset?",
        "rationale": "This would make token-off mean read-only/mutation-disabled instead of fully open on loopback.",
        "stakes": "high"
      },
      {
        "question": "Should ingest use an append-only credential distinct from the admin token?",
        "rationale": "One token cannot separate emitter append rights from pricing/prune authority.",
        "stakes": "high"
      },
      {
        "question": "Is ARGUS intentionally a single-user perimeter-trust tool rather than a per-actor authorization system?",
        "rationale": "If yes, the design should say local agents/scripts with host access are trusted or out of scope.",
        "stakes": "med"
      }
    ]
  }
]
