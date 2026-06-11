# 08 — Obsidian Vault Research (read-only sweep of E:\Workspace.Dev.Notes\OBSIDIAN)

Agent: OBSIDIAN VAULT agent. Date: 2026-06-10. Vault untouched (read-only).
All paths below are vault-relative to `E:\Workspace.Dev.Notes\OBSIDIAN\`.

---

## Sweep coverage (what was searched, where)

| Area | Method | Result |
|---|---|---|
| Whole `Claude\` tree | Grep -i: observability, telemetry, mission control, dashboard, websocket, SSE/server-sent, event stream | 11 + 30 + 41 file hits triaged |
| `Claude\Karpathy.Claude.Code\` (24+ course vaults) | Grep -i hooks/statusline; title-glob ccusage/statusline; targeted reads of knowledge\{skills,tips,tools,glossary,best-practices,anti-patterns} + 40_Concepts + Bootcamp lecture.md | ~20 notes read |
| `Claude\Karpathy.Dev.AgenticEngineering\knowledge\` (large) | Title-regex filters: SSE/observ/monitor/trace/event + token/cost/usage/SQLite/stream | ~350 candidate titles; 35 notes read in full |
| `Claude\Karpathy.PI\` | Folder survey + reads of `__references\shitty-extensions-main\extensions\{cost-tracker,usage-bar,status-widget}.ts`; READMEs of agent-cost-dashboard, pi-telemetry, pi-fleet, agent-of-empires, claude-code-ui, pi-remote-web-ui, pi-statusbar; COMPARISON.md grep | 10 artifacts read. `knowledge\` folder is EMPTY (0 files) |
| `Claude\Karpathy.Dev.Agents.AgenticSystems\` + `...MCP\` | Title filter on observ/monitor/trace/event/cost | 5 ch04-deployment notes read |
| `Claude\Karpathy.Dev.DevOps\knowledge\` | Title filter healthcheck/compose/monitor/dashboard | 3 notes read |
| `Claude\Karpathy.Dev.DotNet\.vault-ingest\proposals\clean-architecture-*-pt02\` | Direct reads: Aspire/OTel notes | 4 notes read |
| `_reference-vaults\` | Listing | digitalgarden, my-obsidian-digital-garden, nn-zero-to-hero-notes — NOT relevant |
| `Claude\Claude.Tools\`, `Insights\`, `_meta\` | Listing | vault-healing scripts / one projects-analysis / collision logs — NOT relevant |

---

## Relevant notes (path + digest)

### A. PI ecosystem — direct prior art mirrored INTO the vault (highest signal)

- `Claude\Karpathy.PI\__references\` — contains ~95 mirrored PI-ecosystem repos. Directly on-mission: `agent-cost-dashboard-master`, `pi-telemetry-main`, `claude-code-ui-main`, `pi-fleet-master`, `agent-of-empires-main`, `pi-remote-web-ui-main`, `pi-statusbar-main`, `pi-bridge-main`, `CodexBar-main`, `pi-token-speed-master`, `pi-zai-usage-master`, `pi-powerline-footer-main`, `oh-my-pi-main`, `harness-engineering-main`.

- `Claude\Karpathy.PI\__references\agent-cost-dashboard-master\README.md` — Pure-Python-stdlib web dashboard covering EXACTLY our stats half. Reads session dirs directly: Pi `~/.pi/agent/sessions`, Oh My Pi `~/.omp/agent/sessions`, Claude Code `~/.claude/projects`, Codex `~/.codex/sessions`. Features to match: global cost stats (input/output/cache breakdown), daily spend chart, per-model breakdown w/ tokens-per-second, per-tool call counts + execution time + ERROR RATES, project view, session browser with subagent grouping, copy-resume-command, transcript export, LLM-time vs tool-time split.

- `Claude\Karpathy.PI\__references\pi-telemetry-main\README.md` — `@jademind/pi-telemetry` PI extension: writes one heartbeat JSON per running PI process to `~/.pi/agent/telemetry/instances/<pid>.json` on lifecycle events (session_start, turn_start, turn_end), heartbeat default 1500ms, ATOMIC file writes, file removed on session_shutdown, stale threshold 10s. Snapshot CLI (`pi-telemetry-snapshot`) aggregates fleet into one JSON (schemaVersion 2): aggregate state `none|working|waiting_input|mixed`, counts, fleet context-pressure summary, per-instance process/system/workspace (cwd+git branch/commit)/session/model/state/context (token usage + pressure: close 85%, near 95%)/routing (tty, tmux pane, terminal-app hints for jump-to-session)/capabilities/`messages.lastAssistantText`. This IS the live-PI-registry feed: consume these files rather than inventing a PI agent-registry.

- `Claude\Karpathy.PI\__references\claude-code-ui-main\README.md` — "Claude Code Session Tracker": daemon watches `~/.claude/projects/` JSONL incrementally → derives session status via XState machine → publishes to Durable Streams → React UI (Kanban by status). State machine to copy: states `idle / working / waiting_for_approval / waiting_for_input`; events derived from log entries: USER_PROMPT (user entry w/ string content), TOOL_RESULT (user entry w/ tool_result array), ASSISTANT_STREAMING (assistant entry no tool_use), ASSISTANT_TOOL_USE, TURN_END (system entry turn_duration/stop_hook_summary). Timeout fallbacks when hooks absent: 5s pending tool_use → waiting_for_approval; 60s no turn-end → waiting_for_input; 5min inactivity → idle. A PermissionRequest hook in `~/.claude/settings.json` gives accurate "Needs Approval" detection (heuristics otherwise). Also AI summaries per session via Haiku/Sonnet, PR/CI status polling.

- `Claude\Karpathy.PI\__references\pi-statusbar-main\README.md` — macOS menu-bar + Python daemon (`pi-statusd`) consuming pi-telemetry + pi-bridge (`~/.pi/agent/statusbridge/registry/<pid>.json` freshness check). Pattern: daemon for discovery/aggregation, thin UI on top; jump/focus actions to the owning terminal.

- `Claude\Karpathy.PI\__references\agent-of-empires-main\README.md` — AoE session manager (TUI + web dashboard, PWA) for CC, PI, Codex, Gemini CLI, etc. Status detection (running / waiting for input / idle), git-worktree isolation, Docker sandboxing, remote phone access via Tailscale Funnel/Cloudflare Tunnel + QR + passphrase. Its pitch line nails our UX target: "one dashboard, one status column… which is stuck, which is waiting on input, which made a mess."

- `Claude\Karpathy.PI\__references\pi-remote-web-ui-main\README.md` — Minimal secure web GUI for PI. Security model: bind 127.0.0.1 ONLY, access via SSH `-L` tunnel, auth = SSH key, no TLS/tokens. One in-process `AgentSession` (pi SDK) shared across browser tabs; events broadcast to all clients; new tab gets full history via `state_sync` message. Notes pi SDK recommendation: use `AgentSession` in-process rather than spawning `pi --mode rpc` subprocesses (for Node hosts).

- `Claude\Karpathy.PI\__references\pi-coding-agent-main\COMPARISON.md` (line 182-187) — CC vs PI integration surface: CC `--print` + `--output-format stream-json`; PI `pi -p`, `--mode json` (JSONL events, full lifecycle), `--mode rpc` (26+ commands, bidirectional JSON, any language), `steer()`/`followUp()` mid-stream control.

- `Claude\Karpathy.PI\__references\shitty-extensions-main\extensions\cost-tracker.ts` — Working parser for PI session logs: `~/.pi/agent/sessions/<dir>/*.jsonl`; entries `type:"message"`, `message.role==="assistant"`, fields `provider`, `model`, `usage.cost.{input,output,cacheRead,cacheWrite,total}`, `entry.timestamp`. Aggregates per provider/day/model; skips malformed lines silently. Color thresholds: >$1/provider warning, >$10 grand-total warning.

- `Claude\Karpathy.PI\__references\shitty-extensions-main\extensions\usage-bar.ts` — Quota panel implementation w/ real endpoints: Claude `https://api.anthropic.com/api/oauth/usage` (Bearer from `~/.pi/agent/auth.json` → `anthropic.access`, header `anthropic-beta: oauth-2025-04-20`; returns `five_hour.utilization`, `seven_day.utilization`, `seven_day_sonnet/opus`, `resets_at`); Codex `https://chatgpt.com/backend-api/wham/usage` (+`ChatGPT-Account-Id`; primary/secondary rate windows used_percent + reset_at + credits.balance); Copilot `api.github.com/copilot_internal/user` (`token ghu_*` auth); Gemini `cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota`. All fetches: 5-6s AbortController timeouts, Promise.race fallbacks, graceful per-provider error strings. Bar coloring: remaining ≤10% error / ≤30% warning / else success.

- `Claude\Karpathy.PI\__references\shitty-extensions-main\extensions\status-widget.ts` — Provider health from public status APIs: `status.anthropic.com/api/v2/status.json`, `status.openai.com/api/v2/status.json`, `githubstatus.com`, Google `appsstatus/dashboard/incidents.json` (Gemini product id `npdyhgECDJ6tB66MxXyo`). Indicator scale none/minor/major/critical/maintenance/unknown; refresh every 5 min; PI extension events `pi.on("session_start"/"session_shutdown")` + `ctx.ui.setStatus()`.

- `Claude\Karpathy.PI\__references\pi-fleet-master\README.md` — Multi-agent orchestration ext: `/fleet-status` (agents, progress, costs), `/fleet-log` (in-memory activity overlay), `/fleet-logs` (persistent per-agent log files: meta/activity/stderr), `/fleet-errors`, `--resume` by REPLAYING PERSISTED EVENTS; constraints block: `max_usd`, `max_minutes`, `task_timeout_ms`, `max_concurrency`. Strict YAML schema validation w/ clear unknown-key errors.

### B. Claude Code course vaults (Karpathy.Claude.Code)

- `knowledge\skills\How to add a hook to Claude Code.md` — hook lifecycle events incl. session-start, pre/post-tool-use, notification, subagent-start, stop; scripts in `.claude/hooks/`, JSON wiring in `.claude/settings.json`; verify with `/hooks`; jq dependency caveat.
- `40_Concepts\A PreToolUse hook can block an action by returning exit code 2.md` — hook stdin JSON shape: session id, cwd, hook event name + event-specific fields (`tool_input.command`); exit 0 proceed, exit 2 block w/ stderr fed back to Claude; trick: temporarily `cat` stdin to a log file to discover an event's input shape.
- `knowledge\best-practices\Match hook language to its lifecycle-event frequency.md` — hooks run SYNCHRONOUSLY; PreToolUse fires dozens of times/session; bash ~10-20ms, Node ~50-200ms, Python ~200-400ms. Critical constraint for our event-emitter hooks.
- `knowledge\skills\How to add a PostToolUse hook that runs a linter.md` — matchers (`edit`/`write`, even specific MCP tools → audit-log DB calls); hooks cost zero tokens unless they return output.
- `knowledge\skills\Get notified when Claude Code needs your input.md` — Notification event hook (empty matcher = all); OS toast patterns.
- `30_Resources\Courses\Claude-Code-Bootcamp-Hooks-MCP-Agentic-AI-Workflows\lecture.md` — hooks = "deterministic enforcement layer… guaranteed every time, outside the context window" (PreToolUse, PostToolUse, Notification, Stop, SessionStart); sessions are directory-scoped notebooks (`--resume`/`--continue`/fork); headless `-p` in CI.
- `knowledge\anti-patterns\Avoid two terminals writing to the same session id.md` — two writers to one session file interleave messages; jumbled transcripts. Dashboard must treat session files as single-writer, multi-reader.
- `knowledge\tools\ccusage.md` + `knowledge\tips\Add ccusage to the status line for live cost tracking.md` — `ccusage statusline` wired via `statusLine: { type: command, command: ... }` in `~/.claude/settings.json`; shows model, session cost, today total, context %, burn rate; refreshes ~10-20s.
- `knowledge\skills\How to set up a live status line with badges.md` — statusLine scripts receive a JSON payload on STDIN on every render and print one line; ANSI thresholds green <50% / yellow 50-75% / red >75%. Integration point: a statusline command can double as a push-telemetry emitter.
- `knowledge\tools\ccstatusline.md` — ready-made status bar incl. 5-hour/7-day limit proximity + reset times; "security-check third-party tools before installing."
- `knowledge\glossary\status line.md`, `40_Concepts\The status line surfaces live context-window usage in Claude Code.md` — `/statusline` natural-language setup; context bar as primary live signal.
- `knowledge\commands\claude -p — print mode for scripts and CI.md` — headless mode for scripted probes.
- `knowledge\patterns\Agentically grep across past sessions to recall a prior decision.md` — session history at `~/.claude/projects/<project>/` treated as queryable external memory; `/recall` skill: query expansion → grep transcripts → context extraction → re-rank → link back to exact session. Also: "Raise the session cleanup period so old sessions are not deleted after 30 days" (retention caveat for our history DB — CC prunes!).
- `40_Concepts\A control plane turns isolated agents into a coordinated system.md` — mission-control blueprint: control plane delegates, orders execution, enforces policy, monitors health; modular components = task router, AGENT REGISTRY (roles, capabilities, schemas, versions, health), policy engine, state manager (recovery), observability hooks (logs+metrics). "Scattered policy logic creates inconsistency."
- `40_Concepts\A durable job queue gives background work retries durability and visibility.md` — persisted queue (pgboss) = survives restarts, retries (3x/30s), queue tables double as visibility surface.
- `40_Concepts\A central tool registry is the single source of truth for available tools.md` — registry `invoke` as the choke point where approval + before/after-tool hooks fire; MCP tools kept distinguishable in UI.

### C. Agentic Engineering knowledge base (Karpathy.Dev.AgenticEngineering\knowledge)

Observability core:
- `anti-patterns\Avoid bolted-on external-only observability.md` — observability only humans can read breaks the agent feedback loop; keep logs/traces/tool-call records in files the NEXT AGENT SESSION can read.
- `glossary\in-harness observability.md` — same concept, named.
- `anti-patterns\Never deploy a Level-3 or higher agent without observability.md` — capture decision chains (tool calls, observations, decisions, costs); "can't audit, can't debug, can't bill, can't blame."
- `worst-practices\Never run agent loops without observability.md`; `worst-practices\Never ship an AI system without observability.md`.
- `anti-patterns\Never scatter agent code traces and logs across separate tools.md` — three tools/three auths kills improvement loops; colocate sessions+traces in one DB in the same Docker stack; stream logs locally; expose reads as cURL-able APIs.
- `best-practices\Always colocate sessions traces and logs with agent code.md` — Postgres in the same docker-compose project; every read exposed as an API endpoint so a coding agent can query without a DB driver.
- `best-practices\Always add a unique request ID for tracing.md` — every request carries an ID ("trace correlation"); pair with structured JSON logs.
- `best-practices\Start tracing from day one of an agentic project.md` — three rules: trace from day one; ONE CONSISTENT RUN ID threaded everywhere; minimal dashboard tracking THE BIG THREE: error rate, latency, cost.
- `best-practices\Always log inputs, outputs, and end-to-end traces from the start.md` — also track latency, token usage, error rates, cost, with threshold alerts; log enough to be useful, not so much analysis drowns.
- `best-practices\Always trace agent decision chains in production.md` — per-step token + dollar cost; sample traces for review even when nothing fails.
- `best-practices\Always use OpenTelemetry middleware at the protocol layer not inside the executor.md` — instrument at the server/protocol boundary, stamp task/context IDs as span attributes; keep agent code clean.
- `best-practices\Prefer a self-hosted observability tool when the data is private.md` — local agent data must not leave the machine (Langfuse/Opik vs hosted LangSmith); validates self-hosted Docker dashboard.
- `worst-practices\Never enable sensitive-data telemetry in production.md` — traces carry metadata (model, token usage, IDs) by default; prompt/response capture only as deliberate opt-in.
- `worst-practices\Never log private chat data to LangSmith hosted tracing.md` — same theme.
- `patterns\Lifecycle hooks for agent observability.md` — AgentHooks on_start/on_end/on_tool_start/on_tool_end/on_handoff feeding live UI + analytics + billing.
- `rules\Always log every agent action to vault log.md for traceability.md` — append-only timestamped action log per automation.
- `glossary\trace replay.md` — capture once, analyze many times offline; traces as deterministic re-runnable inputs (supports an event-sourced store + replayable timeline UI).
- `commands\streamlit — run an agent monitoring dashboard.md` — course-level precedent: per-agent outputs, latency, token usage, quality score in one view.
- `frameworks\Anthropic effective harnesses for long-running agents.md` — long-running agents = distinct failure regime; continuity, state persistence, verification gates.

SSE / streaming mechanics (transport guidance):
- `best-practices\Always emit a final DONE marker on an SSE stream.md` — explicit `data: [DONE]` completion event; socket close is ambiguous.
- `best-practices\Always Flush after every SSE event.md` — unflushed buffers (4KB) kill live UX.
- `best-practices\Always set X-Accel-Buffering no when streaming SSE through a proxy.md` — plus `Cache-Control: no-cache`, `Connection: keep-alive`, `proxy_buffering off` (matters if dashboard sits behind nginx in compose).
- `best-practices\Always split SSE on double-newline and route by named event.md` + `tricks\Tag SSE events with named types to skip payload-shape sniffing.md` — `event: <type>` named frames; client routes by name, payload stays uniform JSON.
- `patterns\Stream agent updates to clients with server-sent events.md` — SSE one-way over plain HTTP = lighter than WebSockets for agent UIs.
- `patterns\Drive UI status from streamed agent events.md` — declarative dict from event name → (label, state); replay stored tool-call items to rebuild UI on reload.
- `patterns\Long-running task with status and artifact update events.md` — A2A shape: submitted(final=false) → working/artifact updates → completed(final=true) closes stream.
- `skills\How to stream agent progress to a browser over WebSocket.md` — if WS used: mutex-guarded writeJSON, typed ProgressEvent, "always send errors as events (console is invisible)".
- `troubleshooting\SSE tokens arrive in bursts not as they generate — proxy or framework is buffering.md` and siblings — buffering is the #1 streaming failure mode.
- `best-practices\Prefer Streamable HTTP over deprecated SSE transport for remote MCP servers.md` — MCP-specific transport note.
- `best-practices\Prefer push notifications over streaming for A2A tasks longer than two minutes.md`.

Cost / guardrails:
- `rules\Never deploy an agent without cost guardrails.md` + `glossary\cost limiter.md` — cap in tokens/dollars/API calls, graceful shutdown or human escalation at budget.
- `best-practices\Always cap agent iterations to control cost.md` — max-step cap = cheapest production guardrail.
- `troubleshooting\Frontier-model agent costs explode — add cost-control and observability.md` — per-run cost ceiling enforced by harness; cost attribution per step; AGGREGATE BY AGENT / USER / PROJECT to answer "who spent what".
- `troubleshooting\Runaway API bill — assign cheap models and add observability.md`.
- `skills\How to model the run cost of an agent.md` — full TCO: API + infra + human review + maintenance; cost per transaction; refresh quarterly.
- `tips\Enable the usage summary so credit burn is always visible.md` — burn visibility must be ALWAYS-ON, not appear-when-nearly-out (too late).
- `tips\Track per-iteration token spend during agentic RAG debugging.md`, `tips\Watch the cost of agent-driven LLM and tool calls.md`.

SQLite specifics (our likely store):
- `troubleshooting\Database is locked — concurrent SQLite writes or a hung process.md` — single-writer discipline needed.
- `tricks\Set check_same_thread False so FastAPI workers share one SQLite connection.md`.
- `rules\Never commit a local vector DB or SQLite file to Git.md`.
- `tricks\Use SQLite Viewer browser tool to inspect db files without installs.md`.

Misc relevant:
- `tips\Count ADK events to measure tool-call efficiency.md` — event-count per task as a cheap efficiency metric (dashboard-friendly).
- `tips\Log every tool call into context so evals can prove tool usage.md`.
- `patterns\Event-driven AI decouples components through a message broker.md`.

### D. Agents.AgenticSystems ch04-deployment (archive)

- `...30-agents-ch04-deployment\best-practices\Always tag every model call with task_id agent_type and cost_tier.md` — request-envelope tagging (NOT log-time tagging — drifts); stable tag schema cardinality for dashboards; anomaly alerts on cost spikes/prompt-length.
- `...\best-practices\Always log full prompt and tool and state at each step.md` — prompt + tool (name, params, response) + state delta per step; append-only, 90-180 day retention; full-capture slow/error paths (sampling drops the rare failures that matter).
- `...\best-practices\Prefer instrumenting observability before scaling traffic.md` — observability is a deploy gate; "verify traces are queryable end-to-end with a sample request" before ramp.
- `...\skills\How to instrument an agent for observability.md` — OTel + OpenLLMetry spans; Grafana boards for token usage, latency, error rate, cost per session.
- `...\patterns\Trace-every-step observability.md` — same, pattern form; traces are PII surfaces.

### E. DevOps + DotNet (deployment & dashboard background)

- `Karpathy.Dev.DevOps\knowledge\best-practices\Always run a health check step after a deployment.md` — `curl --fail /health` gate; same idea as Dockerfile `HEALTHCHECK` for runtime monitoring. Our compose services need healthchecks + a `/health` endpoint.
- `Karpathy.Dev.DevOps\knowledge\tips\Use the slash-cost command to monitor Claude Code spend.md` — `/cost` semantics differ by billing: subscription = "usage included" (cost is hypothetical); API = real token counts. Dashboard cost figures must be labeled accordingly.
- `Karpathy.Dev.DevOps\knowledge\tricks\Add a persistent status bar to monitor context and token limits.md`; frameworks: `Grafana.md`, `Prometheus.md` (present but generic).
- `Karpathy.Dev.DotNet\.vault-ingest\proposals\clean-architecture-...pt02\glossary\aspire dashboard.md` + `frameworks\Aspire.md` + `commands\docker — run Aspire dashboard.md` — Aspire dashboard as containerized OTel sink: UI on 18888, OTLP gRPC 4317 / HTTP 4318, prints a TOKENIZED LOGIN URL on container start (neat local-auth pattern); "same instrumentation, different exporter" environment routing.
- `...\skills\How to wire OpenTelemetry traces and metrics with environment-routed exporters.md` — exporter switch by environment without touching instrumentation code.
- `Karpathy.Dev.AgenticEngineering\knowledge\best-practices\Always add a dockerignore to keep images small.md` (title-level).

### F. In-vault SSE reference implementation

- `Claude\Karpathy.Dev.Java.Springboot\deploy-incident-commander\` — full working project: `backend...service\IncidentEventBus.java`, `web\IncidentTimelineController.java` (SSE), `frontend\src\lib\incidentStream.js`, plus nginx.conf.template handling SSE proxying. A complete local example of event-bus → SSE → JS consumer → timeline UI if implementation reference is wanted.

---

## Prescriptive guidance the design must honor (deduped)

Observability architecture:
1. **In-harness, machine-readable observability** — events/traces/logs must be queryable by agents themselves (files/DB/API), not trapped in a human-only UI. (`AgenticEngineering\anti-patterns\Avoid bolted-on external-only observability.md`, `glossary\in-harness observability.md`)
2. **Colocate everything in one stack** — sessions + traces + logs in one DB inside the same docker-compose project as the dashboard; expose every read as a plain HTTP/cURL endpoint. Never scatter across auth-walled tools. (`best-practices\Always colocate sessions traces and logs with agent code.md`, `anti-patterns\Never scatter agent code traces and logs across separate tools.md`)
3. **Capture decision chains, not request/response pairs** — per step: tool call (name, params, result), decision, state delta, token + dollar cost. (`anti-patterns\Never deploy a Level-3...md`, `best-practices\Always trace agent decision chains in production.md`, `AgenticSystems ch04\Always log full prompt and tool and state at each step.md`)
4. **One consistent run/request ID threaded everywhere** + structured JSON logs; tag every model call with task_id / agent_type / cost_tier at the request envelope (not at log time). (`Always add a unique request ID for tracing.md`, `Start tracing from day one...md`, `AgenticSystems ch04\Always tag every model call...md`)
5. **Day-one minimal dashboard = the big three: error rate, latency, cost.** Don't gold-plate past these first. (`Start tracing from day one of an agentic project.md`)
6. **Observability before scale; verify traces queryable end-to-end before relying on them.** (`AgenticSystems ch04\Prefer instrumenting observability before scaling traffic.md`)
7. **Self-hosted only — local agent data never leaves the machine**; metadata-only telemetry by default, prompt/response content capture is an explicit opt-in; never log secrets/webhook auth values. (`Prefer a self-hosted observability tool...md`, `Never enable sensitive-data telemetry in production.md`, `Never log a webhook secret or authorization value.md`)
8. **Append-only event store with retention policy; traces double as replayable inputs** (event-sourced timeline, post-hoc re-analysis). (`glossary\trace replay.md`, `rules\Always log every agent action to vault log.md...`, ch04 retention 90-180d)
9. **If OTel is used, instrument at the protocol/middleware layer**, not inside agent business logic. (`Always use OpenTelemetry middleware at the protocol layer...md`)

Hook/ingest layer (Claude Code):
10. **Hooks are synchronous and fire constantly — emitters must be near-zero-latency** (shell/node-tier, ~10-20ms budget; fire-and-forget POST or append-to-file; never block the agent). (`Claude.Code\knowledge\best-practices\Match hook language to its lifecycle-event frequency.md`)
11. **Hook contract**: JSON on stdin (session_id, cwd, hook_event_name, tool_input...); exit 0 = proceed, exit 2 = block (PreToolUse only); zero token cost unless output returned. Use the cat-stdin-to-file trick to discover event shapes. (`40_Concepts\A PreToolUse hook can block...md`, `How to add a PostToolUse hook...md`)
12. **Session JSONL files are single-writer; readers must tolerate interleave/malformed lines** (skip silently, parse incrementally/tail). (`Avoid two terminals writing to the same session id.md`, cost-tracker.ts behavior)
13. **Don't assume hook coverage — implement timeout fallbacks** for status derivation (5s → needs-approval, 60s → waiting, 5min → idle) exactly like claude-code-ui. (`claude-code-ui-main\README.md`)
14. **CC pruning**: session transcripts are auto-deleted (default ~30 days) — ingest into our own store; don't treat `~/.claude/projects` as the system of record. (`Agentically grep across past sessions...md` related note)

PI ingest:
15. **Consume PI's existing surfaces instead of inventing new ones**: session JSONL at `~/.pi/agent/sessions` (usage.cost fields), `--mode json` JSONL lifecycle events, `--mode rpc` for control, pi-telemetry heartbeat files (`~/.pi/agent/telemetry/instances/<pid>.json`, atomic writes, stale after ~10s) for live registry. (`pi-telemetry-main\README.md`, `cost-tracker.ts`, `COMPARISON.md`)

Live transport (SSE chosen by vault weight of evidence):
16. **SSE over WebSocket for one-way agent→UI updates**; named event types (`event: tool_call` etc.); split on `\n\n`; flush after every event; emit explicit DONE/final markers; `X-Accel-Buffering: no` + `proxy_buffering off` if proxied; errors are events too (console is invisible). (`patterns\Stream agent updates...`, `Always Flush...`, `Always emit a final DONE marker...`, `Tag SSE events with named types...`, `How to stream agent progress over WebSocket.md`)
17. **Drive UI state from a declarative event-name → (label, state) map; rebuild UI on reconnect by replaying stored events / state_sync snapshot.** (`patterns\Drive UI status from streamed agent events.md`, `pi-remote-web-ui` state_sync)

Cost & limits:
18. **Cost/burn visibility must be always-on** (statusline-grade), with per-agent / per-project / per-user aggregation to answer "who spent what"; label subscription-billed usage as hypothetical cost. (`tips\Enable the usage summary...md`, `troubleshooting\Frontier-model agent costs explode...md`, `DevOps\Use the slash-cost command...md`)
19. **Surface guardrail status: iteration caps, per-run cost ceilings, budget remaining** — the dashboard should display (and ideally alert on) cap proximity; thresholds from vault precedent: warn at 50-75%, red >75% context; quota colors ≤10% remaining = error, ≤30% = warning. (`Always cap agent iterations...`, `Never deploy an agent without cost guardrails.md`, statusline notes, usage-bar.ts)
20. **Alert on threshold anomalies**: cost spikes, prompt-length/token outliers, tool-selection drift, error rates. (`Always log inputs, outputs...`, ch04 notes)

Registry / control plane:
21. **Mission control = control plane components**: agent registry (capabilities, versions, health), task router, policy engine, state manager, observability hooks — registry health + state recovery are first-class. (`40_Concepts\A control plane turns isolated agents into a coordinated system.md`)
22. **Session status model (4 states)**: idle / working / waiting_for_approval / waiting_for_input — proven kanban columns. (`claude-code-ui-main`)
23. **Durable queue/store gives visibility for free** — persisted job/event tables double as the history UI's backing store; resume-by-event-replay (pi-fleet `--resume`). (`A durable job queue...md`, `pi-fleet-master`)

Deployment (Docker):
24. **Healthchecks everywhere**: `/health` endpoint + compose `HEALTHCHECK`/healthcheck gate; `curl --fail` style verification post-deploy. (`DevOps\Always run a health check step after a deployment.md`)
25. **Local-first security**: bind 127.0.0.1 (or print a tokenized login URL on start, Aspire-style); SSH-tunnel for remote access; no secrets in logs or client code. (`pi-remote-web-ui-main`, `aspire dashboard.md`)
26. **SQLite caution under concurrency**: single writer (one ingest daemon), WAL/shared-connection patterns, never commit the DB. (`Database is locked...md`, `Set check_same_thread False...md`, `Never commit a local vector DB or SQLite file to Git.md`)
27. **OTLP convention if OTel route chosen**: 4317 gRPC / 4318 HTTP; environment-routed exporters so instrumentation never changes. (`docker — run Aspire dashboard.md`, OTel skill note)

---

## Surprises & gems

1. **The vault already contains ~95 mirrored PI-ecosystem repos** (`Claude\Karpathy.PI\__references\`), including at least four projects that ARE versions of our dashboard: `agent-cost-dashboard` (stats/history), `pi-telemetry` + `pi-statusbar` (live fleet registry), `claude-code-ui` (live CC session kanban w/ XState status machine), `agent-of-empires` (multi-agent TUI+web manager). The design phase should treat these as competitive analysis / source-of-truth for data formats — no web access needed, it's all on disk.
2. **pi-telemetry's heartbeat-file architecture** (PID-scoped atomic JSON + stale-threshold aggregation, no daemon required) is a drop-in answer for "how do we know which PI agents are alive and what they're doing" — including context-pressure classification (85%/95%) and even terminal-routing metadata for a "jump to session" button.
3. **usage-bar.ts contains working, reverse-engineered quota endpoints** for Claude (oauth/usage w/ 5h+7d windows), Codex, Copilot, Gemini — plus the public status-page JSON APIs for a provider-health strip. Real API shapes, auth-file locations, timeout/fallback handling — all verified code, not blog claims.
4. **claude-code-ui's timeout-fallback state machine** quietly solves the hardest live-status problem (detecting "needs approval" vs "waiting" from JSONL alone) and documents the PermissionRequest hook as the accuracy upgrade.
5. **The synchronous-hook latency table** (bash 10-20ms / node 50-200ms / python 200-400ms) is the single most important constraint on our CC event emitter design — a slow hook would visibly throttle every tool call across all sessions.
6. **Aspire's tokenized login URL printed at container start** is an elegant local-dashboard auth pattern that fits the "premium mission control" feel without account infrastructure.
7. **"In-harness observability" doctrine** (events must be readable by the agents themselves) reframes the dashboard from a passive viewer into part of the agent feedback loop — e.g., agents could query "what did my last session cost" via the same API the UI uses.
8. **CC session auto-pruning (~30 days)** means our ingestor is not optional plumbing — it's the only way to keep durable history.
9. `Karpathy.PI\knowledge\` is EMPTY (0 notes) — PI knowledge lives entirely in `__references` repo mirrors, not atomic notes.
10. The vault holds a complete runnable **SSE timeline reference app** (`deploy-incident-commander`: event bus → SSE controller → JS consumer → nginx SSE config) if implementation patterns are needed verbatim.
