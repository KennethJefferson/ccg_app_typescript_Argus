# 06 — Authoritative Docs, Product UI Teardowns, Standards & Articles

Research agent angle: how to instrument Claude Code (official surfaces, verbatim payloads) + how the best LLM-observability products design their dashboards + whether to align our event schema with OTel `gen_ai.*`.
Date: 2026-06-10. All Anthropic docs fetched live from code.claude.com/docs (current 2026 versions).

---

## Sources

| # | Source | Type | Date seen | Local snapshot |
|---|--------|------|-----------|----------------|
| S1 | https://code.claude.com/docs/en/hooks | Anthropic docs (hooks reference) | 2026-06-10 | `docs-cc-hooks-reference.html` |
| S2 | https://code.claude.com/docs/en/monitoring-usage | Anthropic docs (OTel monitoring) | 2026-06-10 | `docs-cc-monitoring-otel.html` |
| S3 | https://code.claude.com/docs/en/statusline | Anthropic docs (status line) | 2026-06-10 | `docs-cc-statusline.html` |
| S4 | https://code.claude.com/docs/en/sub-agents | Anthropic docs (subagents) | 2026-06-10 | `docs-cc-subagents.html` |
| S5 | https://code.claude.com/docs/en/agent-view | Anthropic docs (background agents / agent view) | 2026-06-10 | `docs-cc-agent-view.html` |
| S6 | https://langfuse.com/docs/observability/data-model + /features/sessions | Langfuse docs | 2026-06-10 | `docs-langfuse-data-model.html` |
| S7 | https://docs.agentops.ai/v2/concepts/traces | AgentOps docs | 2026-06-10 | — (fetched) |
| S8 | https://docs.langchain.com/langsmith/observability-concepts + /dashboards | LangSmith docs | 2026-06-10 | — (fetched) |
| S9 | https://docs.helicone.ai/getting-started/quick-start + /features/sessions | Helicone docs | 2026-06-10 | — (fetched) |
| S10 | https://arize.com/docs/phoenix/tracing/llm-traces | Arize Phoenix docs | 2026-06-10 | — (fetched) |
| S11 | https://www.braintrust.dev/docs/guides/traces | Braintrust docs | 2026-06-10 | — (fetched) |
| S12 | https://opentelemetry.io/docs/specs/semconv/gen-ai/ (+ gen-ai-spans, gen-ai-metrics, gen-ai-agent-spans) | OTel GenAI semconv | 2026-06-10 | `docs-otel-genai-spans.html`, `docs-otel-genai-metrics.html` |
| A1 | https://quesma.com/blog/track-claude-code-usage-and-limits-with-grafana-cloud/ | Article (Jul 2025) | 2026-06-10 | `art-quesma-cc-grafana.html` |
| A2 | https://signoz.io/blog/claude-code-monitoring-with-opentelemetry/ | Article | 2026-06-10 | `art-signoz-cc-otel.html` |
| A3 | https://www.braintrust.dev/articles/agent-observability-complete-guide-2026 | Article (2026) | 2026-06-10 | `art-braintrust-agent-observability-2026.html` |
| A4 | https://niteagent.com/blog/2026-05-25-openinference-vs-otel-agent-tracing/ | Article (May 2026) | 2026-06-10 | `art-niteagent-openinference-vs-otel.html` |
| A5 | https://laminar.sh/article/2026-04-23-top-6-agent-observability-platforms | Article (Apr 2026) | 2026-06-10 | `art-laminar-top6-agent-observability.html` |
| A6 | https://prokopov.me/posts/claude-code-observability-grafana-stack/ (Mar 2026), https://github.com/ColeMurray/claude-code-otel, https://github.com/anthropics/claude-code-monitoring-guide (official ROI/monitoring Docker Compose repo) | Supporting refs | 2026-06-10 | — |

---

## Claude Code instrumentation surfaces

Claude Code now has FOUR first-party observability surfaces. All four can feed the dashboard; they are complementary, not alternatives.

### Surface 1: Hooks (push, real-time, per-event JSON on stdin)

The 2026 hooks reference defines **29 hook events** (up from 9 in 2025). Full list:

`SessionStart`, `Setup`, `UserPromptSubmit`, `UserPromptExpansion`, `PreToolUse`, `PermissionRequest`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Notification`, `MessageDisplay`, `SubagentStart`, `SubagentStop`, `TaskCreated`, `TaskCompleted`, `Stop`, `StopFailure`, `TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `FileChanged`, `WorktreeCreate`, `WorktreeRemove`, `PreCompact`, `PostCompact`, `Elicitation`, `ElicitationResult`.

(`SessionEnd` exists in settings as a configurable event group; the doc's exit-code table references it alongside SessionStart/Setup.)

**Common stdin fields on EVERY hook event (verbatim):**

```json
{
  "session_id": "abc123",
  "transcript_path": "/home/user/.claude/projects/.../transcript.jsonl",
  "cwd": "/home/user/my-project",
  "permission_mode": "default|plan|acceptEdits|auto|dontAsk|bypassPermissions",
  "hook_event_name": "PreToolUse|PostToolUse|...",
  "effort": { "level": "low|medium|high|xhigh|max" }
}
```
Plus, when running as/inside a subagent: `"agent_id": "unique-subagent-id"`, `"agent_type": "Explore|Plan|general-purpose|custom-name"`.

**Event-specific stdin payload fields (verbatim, the ones that matter for the dashboard):**

| Hook event | Extra fields | Notes |
|---|---|---|
| `SessionStart` | `source` (`startup\|resume\|clear\|compact`), `model`, `agent_type?`, `session_title?` | session lifecycle start |
| `UserPromptSubmit` | `prompt` | full prompt text |
| `UserPromptExpansion` | `command_name`, `expanded_prompt` | slash-command/skill expansion |
| `PreToolUse` | `tool_name`, `tool_input` (tool-specific object) | matcher = tool name/regex |
| `PermissionRequest` | `tool_name`, `tool_input`, `permission_rule` | permission dialog shown |
| `PermissionDenied` | `tool_name`, `tool_input`, `denial_reason` | auto-mode classifier denial |
| `PostToolUse` | `tool_name`, `tool_input`, `tool_response` (`{type: success\|error, output, exit_code}`) | the core tool-call record |
| `PostToolUseFailure` | `tool_name`, `tool_input`, `error` (`{type, message}`) | failed tool calls |
| `PostToolBatch` | `tool_calls[]` (`{tool_name, tool_input, status, response}`) | parallel batch resolution |
| `Notification` | `notification_type` (`permission_prompt\|idle_prompt\|auth_success\|elicitation_dialog\|...`), `message` | "needs attention" signal |
| `MessageDisplay` | `message_text` | assistant text as displayed |
| `SubagentStart` | `agent_type`, `agent_id`, `task_description` | multi-agent timeline start |
| `SubagentStop` | `agent_type`, `agent_id`, `result` | multi-agent timeline end |
| `TaskCreated` / `TaskCompleted` | `task_id`, `task_title`, (`task_description` on created) | todo/task tracking |
| `Stop` | `assistant_message` | turn end |
| `StopFailure` | `error_type` (`rate_limit\|overloaded\|authentication_failed\|billing_error\|...`), `error_message` | API-failure turn end |
| `TeammateIdle` | `teammate_name` | agent teams idle |
| `PreCompact` / `PostCompact` | `trigger` (`manual\|auto`) | context compaction |
| `ConfigChange` | `config_source`, `changed_file` | settings drift |
| `CwdChanged` | `previous_cwd` | |
| `FileChanged` | `file_path` | watched-file change |
| `WorktreeCreate` / `WorktreeRemove` | `branch`+`base_path` / `worktree_path` | |
| `Elicitation` / `ElicitationResult` | `mcp_server`, `request` / `user_response` | MCP user-input flows |
| `InstructionsLoaded` | `file_path`, `memory_type`, `load_reason`, `globs?`, `trigger_file_path?`, `parent_file_path?` | CLAUDE.md loads |
| `Setup` | `trigger` (`init\|maintenance`) | |

**settings.json config shape (verbatim essentials):**

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Bash|Edit|Write",        // exact, |-list, regex, "*" or omitted = all
        "hooks": [
          { "type": "command", "command": "/abs/path/script", "args": ["a"], "shell": "bash|powershell",
            "async": false, "timeout": 600, "statusMessage": "...", "if": "Bash(rm *)", "once": false },
          { "type": "http", "url": "http://localhost:8080/hooks",
            "headers": {"Authorization": "Bearer $TOKEN"}, "allowedEnvVars": ["TOKEN"], "timeout": 600 },
          { "type": "mcp_tool", "server": "srv", "tool": "t", "input": {"p": "${tool_input.file_path}"} },
          { "type": "prompt", "prompt": "...$ARGUMENTS", "model": "fast-model", "timeout": 30 },
          { "type": "agent",  "prompt": "...$ARGUMENTS", "timeout": 60 }
        ]
      }
    ]
  },
  "disableAllHooks": false
}
```

KEY for our dashboard: the **`type: "http"` hook** posts the JSON payload directly to a URL — we can point every event at our Docker collector endpoint with zero scripting (`http://localhost:<port>/ingest`), with `async: true` available on command hooks to avoid blocking the agent. MCP tool naming for matchers: `mcp__<server>__<tool>`.

**Hook output contract:** exit 0 + stdout JSON is parsed; exit 2 = blocking error (blocks tool / prompt / stop depending on event); other = non-blocking. JSON output fields: `continue`, `stopReason`, `suppressOutput`, `systemMessage`, and `hookSpecificOutput` (`permissionDecision: allow|deny|ask|defer`, `additionalContext`, `updatedInput`, `updatedToolOutput`, ...). For pure observability we always exit 0 fast and never block.

Hook scopes: `~/.claude/settings.json` (user), `.claude/settings.json` (project), `.claude/settings.local.json`, managed policy, plugin `hooks/hooks.json`, skill/agent frontmatter. Env placeholders: `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_PLUGIN_ROOT}`.

### Surface 2: OpenTelemetry (metrics + log-events + beta traces)

Enable: `CLAUDE_CODE_ENABLE_TELEMETRY=1` plus `OTEL_METRICS_EXPORTER=otlp|prometheus|console`, `OTEL_LOGS_EXPORTER=otlp|console`, `OTEL_EXPORTER_OTLP_PROTOCOL=grpc|http/json|http/protobuf`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_METRIC_EXPORT_INTERVAL` (default 60000ms), `OTEL_LOGS_EXPORT_INTERVAL` (default 5000ms). Per-signal overrides: `OTEL_EXPORTER_OTLP_{METRICS|LOGS|TRACES}_{PROTOCOL|ENDPOINT}`.

Content gates (privacy, all default OFF): `OTEL_LOG_USER_PROMPTS=1` (prompt text), `OTEL_LOG_TOOL_DETAILS=1` (commands, file paths, MCP/skill names, `tool_input` ≤~4K), `OTEL_LOG_TOOL_CONTENT=1` (tool input/output bodies in span events, ≤60KB), `OTEL_LOG_RAW_API_BODIES=1|file:<dir>` (full Messages API request/response JSON; implies all the above). Cardinality: `OTEL_METRICS_INCLUDE_SESSION_ID` (default true), `_INCLUDE_VERSION` (false), `_INCLUDE_ACCOUNT_UUID` (true), `_INCLUDE_ENTRYPOINT` (false), `_INCLUDE_RESOURCE_ATTRIBUTES` (true). Custom dims via `OTEL_RESOURCE_ATTRIBUTES="team.id=x,cost_center=y"` (no spaces). Note: OTEL_* vars are NOT inherited by Bash/hook subprocesses.

**Metrics (meter `com.anthropic.claude_code`; resource `service.name=claude-code`):**

| Metric | Unit | Key attributes beyond standard |
|---|---|---|
| `claude_code.session.count` | count | `start_type`: fresh\|resume\|continue |
| `claude_code.lines_of_code.count` | count | `type`: added\|removed |
| `claude_code.pull_request.count` | count | — |
| `claude_code.commit.count` | count | — |
| `claude_code.cost.usage` | USD | `model`, `query_source` (main\|subagent\|auxiliary), `speed`, `effort`, `agent.name`, `skill.name`, `plugin.name`, `marketplace.name`, `mcp_server.name`, `mcp_tool.name` |
| `claude_code.token.usage` | tokens | `type` (input\|output\|cacheRead\|cacheCreation) + same attribution set as cost |
| `claude_code.code_edit_tool.decision` | count | `tool_name` (Edit\|Write\|NotebookEdit), `decision` (accept\|reject), `source`, `language` |
| `claude_code.active_time.total` | s | `type`: user\|cli |

Standard attributes on everything: `session.id`, `app.version`, `app.entrypoint` (cli|sdk-cli|sdk-ts|sdk-py|claude-vscode), `organization.id`, `user.account_uuid`, `user.account_id`, `user.id`, `user.email`, `terminal.type`, + `OTEL_RESOURCE_ATTRIBUTES` keys. Events additionally carry `prompt.id` (UUID correlating one prompt to all its api_request/tool_result events) and `event.timestamp` + `event.sequence` (monotonic per-session ordering counter).

**Log-events (exact names):**

| Event | Key attributes |
|---|---|
| `claude_code.user_prompt` | `prompt_length`, `prompt` (gated), `command_name`, `command_source` |
| `claude_code.tool_result` | `tool_name`, `tool_use_id`, `success`, `duration_ms`, `error_type`, `decision_type`, `decision_source`, `tool_input_size_bytes`, `tool_result_size_bytes`, `mcp_server_scope`, `tool_parameters` (gated; incl. `bash_command`, `git_commit_id`, `mcp_server_name`, `mcp_tool_name`, `skill_name`, `subagent_type`), `tool_input` (gated) |
| `claude_code.api_request` | `model`, `cost_usd`, `duration_ms`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`, `request_id`, `speed`, `query_source`, `effort`, + attribution set |
| `claude_code.api_error` | `model`, `error`, `status_code`, `duration_ms`, `attempt`, `request_id`, ... |
| `claude_code.api_refusal` | `model`, `request_id` (stop_reason: refusal) |
| `claude_code.api_request_body` / `claude_code.api_response_body` | `body` or `body_ref`, `body_length`, `body_truncated` (only with OTEL_LOG_RAW_API_BODIES) |
| `claude_code.tool_decision` | `tool_name`, `tool_use_id`, `decision` (accept\|reject), `source` (config\|hook\|user_permanent\|user_temporary\|user_abort\|user_reject), `tool_parameters` (gated) |
| `claude_code.permission_mode_changed` | `from_mode`, `to_mode`, `trigger` |
| `claude_code.auth` | `action`, `success`, `auth_method`, `error_category`, `status_code` |
| `claude_code.mcp_server_connection` | `status` (connected\|failed\|disconnected), `transport_type`, `server_scope`, `duration_ms`, `error_code`, `is_plugin`, `plugin.name`, `server_name` (gated) |
| `claude_code.internal_error` | `error_name`, `error_code` |
| `claude_code.plugin_installed` / `claude_code.plugin_loaded` | plugin inventory attrs |
| `claude_code.skill_activated` | `skill.name`, `invocation_trigger` (user-slash\|claude-proactive\|nested-skill), `skill.source`, `skill.kind` |
| `claude_code.at_mention` | `mention_type` (file\|directory\|agent\|mcp_resource), `success` |
| `claude_code.api_retries_exhausted` | `model`, `error`, `status_code`, `total_attempts`, `total_retry_duration_ms` |
| `claude_code.hook_registered` / `claude_code.hook_execution_start` / `claude_code.hook_execution_complete` | `hook_event`, `hook_name`, `hook_type`, `hook_source`, `num_hooks`, `num_success`, `num_blocking`, `num_non_blocking_error`, `num_cancelled`, `total_duration_ms` |
| `claude_code.hook_plugin_metrics` | `plugin_id`, `hook_event`, up to 20 custom keys |
| `claude_code.compaction` | `trigger`, `success`, `duration_ms`, `pre_tokens`, `post_tokens`, `error`, `precompute_reuse` |
| `claude_code.feedback_survey` | survey lifecycle |

**Traces (beta) — new in 2026.** `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1` + `OTEL_TRACES_EXPORTER=otlp`. Span hierarchy:

```
claude_code.interaction                      (root, one per user prompt)
├── claude_code.llm_request                  (model, gen_ai.system=anthropic, gen_ai.request.model,
│                                             input/output/cache_read/cache_creation tokens, ttft_ms,
│                                             duration_ms, stop_reason, gen_ai.response.id,
│                                             gen_ai.response.finish_reasons, agent_id, parent_agent_id)
├── claude_code.hook                         (detailed beta only)
└── claude_code.tool                         (tool_name, duration_ms, result_tokens, tool_use_id,
    │                                         gen_ai.tool.call.id, agent_id, parent_agent_id,
    │                                         file_path/full_command/skill_name/subagent_type gated)
    ├── claude_code.tool.blocked_on_user     (duration_ms, decision, source)  ← permission-wait time!
    ├── claude_code.tool.execution           (duration_ms, success, error)
    └── (Agent tool) subagent llm_request / tool spans nest here
```

Critical joins Anthropic designed in: **`tool_use_id`** is the same on the tool span, on `tool_result` / `tool_decision` events, and in hook payloads; **`session.id`** + **`prompt.id`** + **`event.sequence`** order everything. Bash subprocesses inherit `TRACEPARENT` (W3C) when tracing is on; `claude -p` / Agent SDK sessions accept inbound `TRACEPARENT` so an orchestrator can parent CC's whole trace. Anthropic already emits `gen_ai.*` aliases (`gen_ai.system`, `gen_ai.request.model`, `gen_ai.response.id`, `gen_ai.response.finish_reasons`, `gen_ai.tool.call.id`) alongside its own names.

### Surface 3: Status line (pull, ~per-message JSON snapshot)

`settings.json`: `{"statusLine": {"type": "command", "command": "~/.claude/statusline.sh"}}` (+`refreshInterval` for timer-based refresh). Runs after each assistant message / compact / permission-mode change, debounced 300ms. Full stdin JSON (verbatim, abridged to one example):

```json
{
  "cwd": "...", "session_id": "abc123", "session_name": "my-session",
  "transcript_path": "/path/to/transcript.jsonl",
  "model": {"id": "claude-opus-4-8", "display_name": "Opus"},
  "workspace": {"current_dir": "...", "project_dir": "...", "added_dirs": [],
                "git_worktree": "feature-xyz",
                "repo": {"host": "github.com", "owner": "anthropics", "name": "claude-code"}},
  "version": "2.1.90", "output_style": {"name": "default"},
  "cost": {"total_cost_usd": 0.01234, "total_duration_ms": 45000, "total_api_duration_ms": 2300,
           "total_lines_added": 156, "total_lines_removed": 23},
  "context_window": {"total_input_tokens": 15500, "total_output_tokens": 1200,
                     "context_window_size": 200000, "used_percentage": 8, "remaining_percentage": 92,
                     "current_usage": {"input_tokens": 8500, "output_tokens": 1200,
                                       "cache_creation_input_tokens": 5000, "cache_read_input_tokens": 2000}},
  "exceeds_200k_tokens": false,
  "effort": {"level": "high"}, "thinking": {"enabled": true},
  "rate_limits": {"five_hour": {"used_percentage": 23.5, "resets_at": 1738425600},
                  "seven_day": {"used_percentage": 41.2, "resets_at": 1738857600}},
  "agent": {"name": "security-reviewer"},
  "pr": {"number": 1234, "url": "...", "review_state": "pending"},
  "worktree": {"name": "my-feature", "path": "...", "branch": "worktree-my-feature",
               "original_cwd": "...", "original_branch": "main"}
}
```

This is the ONLY surface that gives **live context-window % and Claude.ai rate-limit %** — neither hooks nor OTel carry them. A statusline script that tees this JSON to our collector gives per-session context gauge + 5h/7d limit gauges for free. Related: `subagentStatusLine` setting receives `columns` + `tasks[]` where each task = `{id, name, type, status, description, label, startTime, tokenCount, tokenSamples, cwd}` — i.e., a ready-made live subagent feed.

### Surface 4: Transcripts + agent view (files on disk / TUI)

- Main transcripts: `~/.claude/projects/{project-slug}/{sessionId}.jsonl`; subagent transcripts: `~/.claude/projects/{project}/{sessionId}/subagents/agent-{agentId}.jsonl` (persist independently of main-thread compaction; cleanup per `cleanupPeriodDays`, default 30). Compaction events recorded in-transcript with `preTokens`.
- `claude agents` (agent view) is Anthropic's own multi-session mission control: sessions grouped **Needs input → Ready for review → Working → Completed** (attention-first, not chronological); each row = state icon (animated/yellow/green) + session name + one-line Haiku-generated activity summary (refresh ≤1/15s + on turn end) + time-since-change + PR badge; filters `s:working`, `s:blocked`, `#<PR>`; older completed rows fold into "… N more". A supervisor process keeps sessions alive; state persists on disk. Subagents/teammates do NOT appear as rows — our dashboard can go deeper than Anthropic's own UI here.

---

## Product UI teardowns

| Product | Leads with | Trace visualization | Sessions/multi-turn | Filters & aggregates | Notable |
|---|---|---|---|---|---|
| **Langfuse** | Traces list → trace detail | Tree of nested observations (span/generation/event) + **timeline view** for latency debugging | Sessions group traces by `sessionId`; "session replay" of whole interaction; bookmark/share/score sessions | Filter by user, session, cost, latency, env, tags, release, metadata; trace+session cost/latency rollups | OTel-based backbone; data model = trace → observations, session → traces |
| **AgentOps** | Trace list w/ filters → trace detail | **Timeline view** (chronological waterfall) AND **tree view** (parent-child of agents/ops) — both offered | Trace ≈ session (one workflow execution); "session replay" framing | Analytics tab: aggregated metrics across traces; auto-captured host/system metadata | Dual timeline+tree is the pattern to copy for agent runs |
| **LangSmith** | Project → prebuilt dashboard + traces | Run tree (trace = tree of runs); LangGraph Studio adds agent-graph view w/ breakpoints & state editing | **Threads** view links traces by `session_id`/`thread_id`/`conversation_id` for multi-turn | Prebuilt dashboard: 6 sections — Traces (count/latency/error rate), LLM Calls, **Cost & Tokens by token type**, **Tools (top-5 by count/error/latency)**, Run Types, Feedback. Global group-by on tags/metadata; custom dashboards | 25k runs/trace limit; tool-centric top-5 panels are a strong pattern |
| **Helicone** | Requests table (live, seconds-fresh) | **Sessions = tree by path convention** `Helicone-Session-Id/-Path/-Name`; path `/abstract/outline/lesson-1` renders hierarchy | Session groups requests across time | Filter by custom properties, users, models; cost/latency/users dashboards | Proxy-first (gateway); path-based hierarchy is trivially mappable to our agent→subagent→tool nesting |
| **Arize Phoenix** | Projects → traces | **Waterfall + tree** trace detail; spans typed by OpenInference span kinds (LLM, TOOL, AGENT, CHAIN, RETRIEVER, EMBEDDING, RERANKER) | Sessions group traces into conversations/user sessions | Latency, token breakdowns, exceptions, doc relevance; filtering+aggregation in project view | Span-kind typing drives icons/colors — makes 2,000-span traces scannable |
| **Braintrust** | Logs (real-time) → trace detail | Nested spans typed eval/task/llm/function/tool/score/classifier | Trace = one request/interaction | Per-span Input/Output/Metadata/Metrics(latency, tokens, cost)/Scores; filter/search; Monitor page | Eval-first: production traces convert to eval datasets; "Loop" AI assistant over traces |
| **Laminar** (per A5) | **Transcript view — conversation rendering, NOT a span tree** | Realtime streaming of running traces; rollout/replay from any span; SQL over traces; full-text search | Signals = natural-language outcome tracking | — | #1-ranked 2026 dev pick; their thesis: agent traces should read like conversations first, trees second |

**Cross-product synthesis:** every serious product converges on (1) a filterable run/session LIST as the entry point, (2) a dual **tree + timeline/waterfall** trace detail, (3) per-span chips for tokens/cost/latency/model, (4) session-level grouping for multi-turn, (5) live/streaming ingestion measured in seconds. Differentiators in 2026: conversation-style transcript rendering (Laminar), agent-graph views (LangSmith Studio), attention-first grouping (Claude agent view), natural-language/SQL querying over traces.

---

## Standards verdict

**State of play (June 2026):**
- **OTel GenAI semconv**: still **Development** status (unstable; gated by `OTEL_SEMCONV_STABILITY_OPT_IN=gen_ai_latest_experimental`). Defines: spans for inference + agents (`gen_ai.operation.name` ∈ chat, generate_content, text_completion, embeddings, **create_agent, invoke_agent, invoke_workflow, execute_tool, retrieval**); span naming `"{operation} {model}"`, `"invoke_agent {gen_ai.agent.name}"`, `"execute_tool {gen_ai.tool.name}"`; attrs `gen_ai.provider.name` (successor to deprecated `gen_ai.system`), `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`, `gen_ai.conversation.id`, `gen_ai.agent.id/name/description/version`, `gen_ai.tool.name`, `gen_ai.tool.call.id`, `gen_ai.response.finish_reasons`, `gen_ai.response.id`, `error.type`; opt-in content attrs `gen_ai.input.messages` / `gen_ai.output.messages` / `gen_ai.system_instructions` / `gen_ai.tool.definitions` (schema-validated, off by default). Metrics: `gen_ai.client.token.usage` (histogram, `{token}`, attr `gen_ai.token.type`=input|output), `gen_ai.client.operation.duration` (histogram, s), `gen_ai.client.operation.time_to_first_chunk`, `gen_ai.client.operation.time_per_output_chunk`, `gen_ai.server.request.duration`, `gen_ai.server.time_per_output_token`, `gen_ai.server.time_to_first_token`. Anthropic + MCP have provider-specific pages.
- **OpenInference** (Arize): span-kind taxonomy (LLM/TOOL/AGENT/CHAIN/RETRIEVER/RERANKER) + rich message capture; most production-tested; by 2026 its instrumentations emit BOTH `openinference.*` and `gen_ai.*` for compatibility (convergence in progress).
- **OpenLLMetry** (Traceloop): pure OTel-GenAI alignment; ServiceNow acquisition (Mar 2026) validated OTel as the substrate.
- One dissenting article (A4) still recommends OpenInference-first for richer tool spans, but it understates the current OTel agent-span spec (which now has execute_tool/invoke_agent).

**Recommendation for our schema:**
1. **Align names with `gen_ai.*` where a concept maps 1:1** — `gen_ai.usage.input_tokens/output_tokens`, `gen_ai.request.model`, `gen_ai.provider.name` (`anthropic` for CC; PI's backing provider otherwise), `gen_ai.tool.name`, `gen_ai.tool.call.id`, `gen_ai.agent.id/name`, `gen_ai.conversation.id` (= CC `session_id`), `gen_ai.operation.name` (`invoke_agent` for sessions/subagents, `execute_tool` for tool calls, `chat` for LLM requests). This is near-free: **Claude Code's own beta traces already emit these exact aliases**, so CC-OTel data and hook-derived data join cleanly.
2. **Keep CC-native fields verbatim in a `claude_code.*` / `cc.*` extension namespace** (`tool_use_id`, `prompt.id`, `decision_source`, `permission_mode`, `effort`, `cache_read_tokens`/`cache_creation_tokens` — note OTel has no cache token type yet, a real gap for Anthropic cost math).
3. **Do NOT adopt OpenInference wholesale**; borrow only its span-kind idea as a `span.kind`-style enum (llm | tool | agent | chain) for UI icons/colors. Treat gen_ai.* as wire-naming, not as a storage constraint — semconv is still unstable, so version-tag our events (`schema_version`).
4. Accept OTLP at the collector (so `OTEL_LOGS_EXPORTER=otlp` → our endpoint works), but our primary ingest stays the HTTP hook push, which is richer (full tool_input/tool_response without content gates) and real-time (no 5–60s export interval).

---

## Design takeaways

1. **Two-plane architecture, joined by IDs.** Plane A: hooks (HTTP type or async command POST) = real-time semantic events with full payloads. Plane B: OTel OTLP = metrics (cost/tokens/LoC/decisions) + optional beta traces. Join keys are built in: `session_id`, `tool_use_id`, `prompt.id`, `agent_id`/`parent_agent_id`, `event.sequence` for ordering. Statusline tee adds context-% and rate-limit gauges; transcript JSONL tail is the deep-dive/backfill fallback.
2. **Lead with an attention-first session board, not a chart wall.** Anthropic's own agent view groups Needs input → Working → Completed with one-line live summaries; SigNoz/LangSmith lead with aggregate dashboards for org questions. For local mission-control the right landing page is the session board (with cost/token chips per row), charts one level down.
3. **Trace detail must offer BOTH tree and timeline (waterfall), plus a transcript mode.** AgentOps + Phoenix ship tree+timeline; Laminar's 2026 #1 ranking was earned by rendering traces as conversations first. For coding agents: transcript view for "what happened", waterfall for "where did the time go" (incl. CC's `tool.blocked_on_user` span = permission-wait, a uniquely actionable lane), tree for multi-agent nesting.
4. **Multi-agent timeline = swimlane per `agent_id`, parented by `parent_agent_id`**, fed by SubagentStart/SubagentStop hooks (+`task_description`, `result`) and `subagentStatusLine` tasks[] (live `tokenCount`, `status`, `startTime`). CC's own UIs don't show subagents as rows — this is our dashboard's clearest value-add.
5. **Standard chip set per event/row:** model, input/output/cacheRead/cacheCreation tokens, cost USD, duration_ms, success/error, decision+source. Cache-token split matters: cacheRead is ~10x cheaper — every product that shows only in/out tokens misrepresents CC cost.
6. **Permission/decision analytics are a first-class panel** (unique to coding agents): accept vs reject rate by tool and by source (config/hook/user), `tool.blocked_on_user` wait time, `permission_mode_changed` escalations — this is both a trust metric (SigNoz) and a security audit trail (official docs' SIEM section).
7. **Alerting for agents per Braintrust/Coralogix 2026 guidance:** alert on semantic signals, not just infra — cost spike per session, token burn rate, loop detection (same tool+input repeating), `api_retries_exhausted`, `StopFailure` rate-limit errors, stuck "needs input" age, error-class frequency. Failures should be convertible into replayable cases.
8. **Live tail UX:** seconds-fresh ingest is table stakes (Helicone "appears within seconds", Laminar realtime streaming). Use the 5s OTel logs interval or instant hook POSTs; debounce UI updates (CC debounces statusline at 300ms; agent-view summaries refresh ≤1/15s) — refresh discipline keeps a live wall readable.
9. **Filters that matter** (union of all products): session/agent, model, tool name, status/error class, decision source, time range, project/cwd, git repo+branch+worktree, cost/latency thresholds, free text. Top-5 leaderboards (tools by count/error/latency — LangSmith) beat exhaustive tables on an overview page.
10. **Privacy/config posture:** default-on full capture is fine for a local single-dev tool (hooks see everything regardless of OTel gates), but keep the OTel content gates (`OTEL_LOG_*`) documented for anyone pointing CC at a shared collector; never forward `user.email` off-box.

---

## Assets saved

All under `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__references\articles\`:

| File | Content |
|---|---|
| `docs-cc-hooks-reference.html` | Claude Code hooks reference (29 events, payloads, config) |
| `docs-cc-monitoring-otel.html` | Claude Code OTel monitoring (metrics/events/traces tables) |
| `docs-cc-statusline.html` | Status line doc (full stdin JSON schema) |
| `docs-cc-subagents.html` | Sub-agents doc (transcripts, resume, background, agent IDs) |
| `docs-cc-agent-view.html` | Agent view doc (Anthropic's multi-session board) |
| `docs-otel-genai-spans.html` | OTel GenAI span semconv |
| `docs-otel-genai-metrics.html` | OTel GenAI metrics semconv |
| `docs-langfuse-data-model.html` | Langfuse observability data model |
| `art-quesma-cc-grafana.html` | Quesma: CC + OTel + Grafana Cloud (usage/limits) |
| `art-signoz-cc-otel.html` | SigNoz: CC monitoring, 11 recommended panels |
| `art-braintrust-agent-observability-2026.html` | Braintrust: agent observability guide 2026 |
| `art-niteagent-openinference-vs-otel.html` | OpenInference vs OTel GenAI comparison (May 2026) |
| `art-laminar-top6-agent-observability.html` | Laminar: top-6 platforms ranking, UI lessons (Apr 2026) |

Findings doc: `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__research\06-articles-otel.md` (this file).
