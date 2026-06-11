# GitHub Prior Art: AI Coding Agent Observability Dashboards

Research date: 2026-06-10. Method: `gh search repos` / `gh api` (authed CLI), verified star counts, licenses, push dates via API. 15 repos cloned depth-1 into `__references\repos\`.

## Sources

- GitHub API repo lookups for all seed repos (`gh api repos/<owner>/<repo>`)
- `gh search repos` queries: `"claude code" observability`, `"claude code hooks" dashboard`, `topic:claude-code`, `"claude code" monitor dashboard`, `"ai agent" "mission control"`, `"claude code" session viewer`, `claude jsonl transcript`, `pi-coding-agent`, `earendil`, `"claude code" telemetry grafana`, `topic:llm-observability`, `topic:agent-monitoring`, `"claude code" web ui`, `ccusage`, `"agent sessions" claude`, `"multi-agent" timeline visualization`
- Direct code inspection of all 15 clones (schemas, hook configs, parsers, package manifests)
- Key facts verified in-source: agents-observe envelope (`hooks/scripts/lib/agents/default.mjs`), agentsview schema (`internal/db/schema.sql`), vibe-kanban normalized log enum (`crates/executors/src/logs/mod.rs`), claude-code-log Pydantic transcript models (`claude_code_log/models.py`), hoangsonww DB schema (`server/db.js`)

Seed-list corrections discovered:
- `ruvnet/claude-flow` is now **`ruvnet/ruflo`** (58.8k stars, redirects)
- `omnara-ai/omnara` was **archived Jan 2026** — postmortem in README: wrapping the CC CLI "became unfeasible to maintain"; they rebuilt on the Claude Agent SDK
- `stravu/crystal` is now branded **Nimbalyst** (still MIT, Electron)
- `badlogic/claude-trace` no longer exists as a standalone repo (lives inside `badlogic/lemmy`)
- `jayminwest/overstory` archived May 2026; successor is **`jayminwest/warren`** (control plane + UI for cloud agents)

## Ranked repo map

Cloned repos in bold. Ranked by usefulness to our build (web, Docker, SQLite, live events, CC+PI, multi-agent timeline).

| # | Repo | Stars | What it is | Capture mechanism | Stack | Steal this | License |
|---|------|------:|------------|-------------------|-------|------------|---------|
| 1 | **simple10/agents-observe** | 589 | Real-time multi-agent observability dashboard for CC + Codex (CC plugin) | Hooks → bash/node CLI → HTTP POST envelope → server | Hono + better-sqlite3 + ws (Docker); React 19 + Radix + Tailwind client | Whole architecture: envelope contract, agent-class adapter libs, hooks.json, WS live stream | MIT |
| 2 | **matt1398/claude-devtools** | 3,545 | "Missing DevTools for CC" — session/tool/subagent/context inspector | Tails `~/.claude/projects` JSONL (zero config) | Electron + standalone Fastify server (Docker :3456); React, Tailwind, react-virtual | 7-category per-turn context attribution; subagent execution trees; noise filtering; Docker standalone mode | MIT |
| 3 | **kenn-io/agentsview** | 1,289 | Local-first session intelligence for 20+ agents; "100x faster ccusage" | Discovers + syncs agent session files into SQLite; live sessionwatch | Go single binary + Svelte UI; SQLite or Postgres; Docker image | Multi-agent parser layer (claude.go, codex.go…); session health-score/outcome columns; LiteLLM pricing; Docker ro-mount pattern | MIT |
| 4 | **BloopAI/vibe-kanban** | 26,894 | Kanban to orchestrate 10+ coding agents in worktrees | Spawns agent CLIs, parses stdout/session logs per executor | Rust (axum, sqlx/SQLite) + React; Tauri desktop | `NormalizedEntry` cross-agent event enum; executor adapter pattern; approvals flow (`ToolStatus::PendingApproval`) | Apache-2.0 |
| 5 | **jayminwest/overstory** | 1,322 | Multi-agent orchestration w/ web UI; 11 runtime adapters incl. **PI** | Hooks install + headless spawn + event store/tailer | TypeScript/Bun; SQLite mail bus; React UI (`ov serve` :7321) | `AgentRuntime` interface, `pi.ts` + `pi-guards.ts` adapters, mail-bus concept | MIT (archived) |
| 6 | **daaain/claude-code-log** | 1,085 | JSONL → HTML/MD/TUI converter with timeline | Parses `~/.claude/projects` JSONL | Python, Pydantic, mistune | The field-level Pydantic schema of CC transcripts (entry types, usage, sidechains) — canonical parse reference | MIT |
| 7 | **hoangsonww/Claude-Code-Agent-Monitor** | 449 | Hooks→SQLite→WS→React live agent dashboard + kanban | Hooks (hook-handler.js) → HTTP; JSONL import backfill | Node/Express + ws + better-sqlite3; React/Vite/Tailwind; D3 | DB schema (sessions/agents/events/token_usage/model_pricing); JSONL backfill script; web-push waiting-for-input alerts | MIT |
| 8 | **ryoppippi/ccusage** | 15,878 | The canonical CC token/cost CLI (now Rust core + TS) | Parses local JSONL usage records | Rust crates + TS monorepo; MCP server mode; statusline | Cost calculation logic, cache-token handling, 5-hour billing blocks, model pricing | MIT-style (see repo) |
| 9 | **davila7/claude-code-templates** | 27,897 | CLI w/ full analytics dashboard (`--analytics`, :3333) | chokidar FileWatcher on `~/.claude` + process detection | Node/Express + WebSocket; vanilla-JS dashboard components | StateCalculator (live session states), ProcessDetector, AgentAnalyzer, mobile chats view, Cloudflare tunnel share | MIT |
| 10 | **evilmartians/agent-prism** | 358 | React component library for agent trace visualization | N/A (renders OTel spans you provide) | React 19 + Tailwind + Radix; copy-paste via degit; Storybook | TraceViewer/TreeView/DetailsPanel/SpanCard components — hierarchical span timeline UI, ready to restyle dark | MIT |
| 11 | **chiphuyen/sniffly** | 1,238 | CC log analyzer dashboard (stats, error analysis, sharing) | Batch-parses JSONL on startup + memory cache | Python FastAPI + vanilla JS + Chart.js | Error categorization taxonomy; message-history walkthrough UX; share-link feature | MIT |
| 12 | **omnara-ai/omnara** | 2,644 | Mission control SaaS for CC (web+mobile, talk to agents anywhere) | Wrapped/instrumented CC CLI + SDK relay (the fatal choice) | FastAPI + Postgres; React web; React Native mobile | Agent-instance/message data model; question-to-user flow; push notifications. Also: the postmortem itself | Apache-2.0 (archived) |
| 13 | **ColeMurray/claude-code-otel** | 432 | Docker-compose OTel observability stack for CC | CC native OTel env vars → collector | OTel Collector + Prometheus + Loki + Grafana | collector-config.yaml; Grafana dashboard JSON (cost/tool/session panels); CC OTel env var docs | MIT |
| 14 | **Maciek-roboblog/Claude-Code-Usage-Monitor** | 8,172 | Real-time terminal usage monitor w/ predictions | Parses JSONL usage; P90 statistics | Python + Rich TUI | `p90_calculator.py`, burn-rate math, plan-limit model (`plans.py`) | MIT |
| 15 | **The-Vibe-Company/companion** | 2,360 | Was: web/mobile UI for CC; now: agent fleet provisioning | Wrapped agent runtimes; legacy UI in `archived/legacy-companion` | Go control plane + React/Vite web | Fleet/registry concepts; Tailscale-private dashboard pattern | MIT |

### Notable, not cloned (notes only)

| Repo | Stars | Why it matters | Why not cloned |
|------|------:|----------------|----------------|
| disler/claude-code-hooks-multi-agent-observability | 1,448 | The original hooks→Bun→SQLite→Vue live event pipeline | Owned by another research agent |
| getagentseal/codeburn | 7,807 | Multi-agent cost TUI (CC/Codex/Cursor), excellent cost UX | TUI, not web; cost logic covered by ccusage/agentsview |
| ruvnet/ruflo (claude-flow) | 58,755 | Swarm meta-harness w/ built-in monitoring | Giant platform; orchestration not observability |
| siteboon/claudecodeui (CloudCLI) | 11,760 | Web/mobile GUI to drive CC remotely; browses JSONL projects | Remote-control UI, not observability; large |
| smtg-ai/claude-squad | 7,761 | tmux+worktree multi-session manager | **AGPL-3.0 — do not copy code**; TUI |
| builderz-labs/mission-control | 5,254 | Self-hosted orchestration "mission control" w/ spend monitoring | Platform-scale; OpenClaw-era ecosystem |
| entireio/cli | 4,483 | Captures agent sessions via git hooks, indexed alongside commits | Different angle (git-centric provenance) |
| stravu/crystal (Nimbalyst) | 3,077 | Parallel CC/Codex sessions in worktrees, Electron | Desktop; vibe-kanban covers the pattern better |
| wbopan/cui | 1,152 | Web UI for CC agents (Claude Agent SDK based) | Control UI; overlaps companion/claudecodeui |
| rcarmo/piclaw | 725 | **PI agent web UI** ("pi in a web trenchcoat") | Skimmed; PI RPC-mode wrapping reference if we add PI control |
| es617/claude-replay | 715 | Sessions → self-contained embeddable HTML replays | Export feature idea only |
| mm7894215/TokenTracker | 677 | 22-tool token tracking, menu bar + widgets | macOS-centric |
| jazzyalex/agent-sessions | 620 | macOS multi-agent session browser/search/resume | Swift/macOS |
| nilbuild/claude-run | 604 | Beautiful web UI for CC history | Pretty but read-only history |
| nateherkai/token-dashboard | 568 | JSONL → cost hotspot analytics | Covered by agentsview/ccusage |
| Arindam200/cc-lens | 520 | Real-time CC monitoring dashboard | Younger overlap of agents-observe |
| minghinmatthewlam/pi-gui | 489 | Electron GUI for **PI runtime** | PI RPC reference; desktop |
| vivekchand/clawmetry | 371 | Observability for 12 agent runtimes | Newer, thinner than agentsview |
| delexw/claude-code-trace | 302 | Rust JSONL viewer w/ live tail (desktop/web/TUI) | Overlaps claude-devtools |
| Piebald-AI/splitrail | 190 | Usage tracker that already supports **Pi Agent** | Rust TUI; PI-parsing reference if needed |
| lis186/ccxray | 188 | Transparent HTTP proxy + dashboard for CC API traffic | Proxy capture = brittle vs hooks/JSONL |
| illegalstudio/lazyagent | 165 | Terminal monitor for CC/Cursor/OpenCode/**pi** | TUI |
| FlorianBruniaux/ccboard | 73 | Single Rust binary: TUI 9 tabs + web UI, budget alerts | Small; ideas only |
| jayminwest/warren | 69 | Overstory successor: control plane + UI for sandboxed agents | Early (69★); watch it |
| hulryung/mohano | 4 | Hooks-powered timeline + task-graph + agent views | Tiny but concept matches our multi-agent timeline exactly |
| JamesDBartlett3/claude-code-token-usage-dashboard | 1 | Hook→SQLite→SSE dashboard, model-aware pricing | Tiny; validates our exact architecture |
| langfuse / opik / helicone / lmnr / logfire / agentops | 3k–29k | Big LLM observability platforms (OTel-native, eval suites) | Out of scope per mission — heavy multi-service platforms; agent-prism gives us the trace UI without the platform |

## Per-repo notes (cloned)

### 1. agents-observe — `__references\repos\agents-observe`
- **Stack:** Server: Hono + @hono/node-server + better-sqlite3 + ws, runs in Docker. Client: React 19, Radix UI, Tailwind, @tanstack/react-query + react-virtual, cmdk, lucide-react, react-diff-viewer-continued. Distributed as a CC plugin (marketplace install).
- **Capture:** CC hooks (`hooks/hooks.json` registers Setup, SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PostToolUse, Notification, Stop, SubagentStop…) → `hook.sh` (fire-and-forget, non-blocking) → `observe_cli.mjs` reads stdin JSON, dispatches to per-agent-class lib (`lib/agents/claude-code.mjs`, `codex.mjs`, `default.mjs`) whose `buildHookEvent()` constructs the envelope → HTTP POST to server.
- **Event envelope (Layer 1 contract):** `{ agentClass, sessionId, agentId, hookName, cwd, timestamp, payload (raw hook JSON), _meta: { session: { transcriptPath, startCwd }, project: { slug } }, flags: { startsNotification, clearsNotification, stopsSession } }`. Server is agent-class-neutral; it applies flags mechanically. This is the cleanest multi-agent contract found anywhere.
- **Storage (SQLite, WAL):** `projects(id, slug, name)`, `sessions(id TEXT PK, project_id, slug, started_at, stopped_at, transcript_path, start_cwd, metadata, last_activity, pending_notification_ts)`, `agents(id…)`, `events(id, agent_id, session_id, hook_name, timestamp, created_at, cwd, _meta, payload JSON)`. Idempotent PRAGMA-guarded migrations inline.
- **UI:** Live WS event stream, agent hierarchy (parent/subagent), filtering/search, expandable payload rows, timeline icons that jump to events, session token/cost stats modal, human-readable session names ("twinkly-hugging-dragon").
- **Maintenance:** Active (pushed 2026-06-04). MIT.
- **Copy:** envelope contract + per-agent adapter libs (drop-in path to PI support), hooks.json, fire-and-forget hook.sh, sessions/events schema, notification-pending state machine. **Avoid:** Docker-only server requirement for the hook path adds install friction; we can run the server natively too.

### 2. claude-devtools — `__references\repos\claude-devtools`
- **Stack:** Electron + electron-vite, but ships a **standalone server** (`src/main/standalone.ts`, Fastify + @fastify/static, Docker compose, port 3456) — proof you can split the core from Electron. React + Tailwind + @tanstack/react-virtual + dnd-kit.
- **Capture:** Pure JSONL tailing of `~/.claude/` (projects, todos, memory). No hooks, no wrapper, zero config. `src/main/services/` split: `discovery/` (find sessions), `parsing/` (transcript → chunks), `analysis/` (token attribution, semantic steps, noise filtering), `infrastructure/` (watchers).
- **Killer feature:** per-turn context-window attribution across 7 categories (CLAUDE.md global/project/dir, skills, @-mentions, tool I/O, thinking, team overhead, user text) with compaction visualization. Also full subagent execution trees with per-agent tool traces, tokens, duration, cost.
- **Maintenance:** Very active; born from the CC v2.1.20 "hidden output" backlash. MIT.
- **Copy:** context attribution model, chunk-building + noise-filtering pipeline (`test/test-chunk-building.ts` etc. document it), subagent tree UX, Docker standalone packaging. **Avoid:** Electron shell (we are web-first); no live multi-agent registry (single-machine file reads).

### 3. agentsview — `__references\repos\agentsview`
- **Stack:** Go single binary (cmd/, internal/) + Svelte frontend; SQLite default, optional Postgres (`pg serve`); official Docker image + `docker-compose.prod.yaml`.
- **Capture:** Filesystem discovery + incremental sync of session stores for 20+ agents — `internal/parser/` has per-agent parsers: claude.go (+subagents), codex.go, gemini.go, cursor.go, copilot.go, amp.go, kimi.go, antigravity (with crypto/proto decoding!), chatgpt.go, hermes.go, forge.go, etc. `sessionwatch/` does live tailing; `importer/` backfills.
- **Storage schema (internal/db/schema.sql) — the richest session model found:** `sessions` has file identity (path/size/mtime/inode/device/hash) for incremental sync, `parent_session_id` + `relationship_type`, token aggregates, **quality signals**: `tool_failure_signal_count`, `tool_retry_count`, `edit_churn_count`, `consecutive_failure_max`, `outcome`/`outcome_confidence`, `compaction_count`, `mid_task_compaction_count`, `context_pressure_max`, `health_score`/`health_grade`, plus `parser_malformed_lines`, `data_version` (schema-drift armor), `secret_leak_count`. `messages` keeps ordinal, role, thinking_text, token_usage JSON, `is_sidechain`, `is_compact_boundary`, source uuids. Stats table maintained by triggers.
- **Pricing:** `internal/pricing/litellm.go` + fallback table + model-name normalization.
- **Docker pattern to copy:** ro-mount each agent's session dir (`-v ~/.claude/projects:/agents/claude:ro -e CLAUDE_PROJECTS_DIR=/agents/claude`) — exactly how our container should read host transcripts. Also `--public-url`/Host-header DNS-rebinding guard.
- **Maintenance:** Very active (pushed 2026-06-09). MIT.
- **Copy:** schema (especially health/outcome signals + file-identity sync columns), Docker mount pattern, LiteLLM pricing, per-agent parser isolation. **Avoid:** Go if we standardize on TS — but the schema translates directly.

### 4. vibe-kanban — `__references\repos\vibe-kanban`
- **Stack:** Rust workspace (33 crates: server, db, executors, worktree-manager, relay-* for remote access) + React frontend + Tauri. SQLite via sqlx.
- **Capture:** Spawns agent CLIs as executors (`crates/executors/src/executors/`: claude/, codex/, cursor/, gemini.rs, opencode/, amp.rs, copilot.rs, droid/, qwen.rs + ACP) and normalizes their output streams.
- **Event schema to steal (`crates/executors/src/logs/mod.rs`):** `NormalizedConversation { entries, session_id, executor_type, prompt, summary }`; `NormalizedEntryType = UserMessage | UserFeedback{denied_tool} | AssistantMessage | ToolUse{tool_name, action_type, status} | SystemMessage | ErrorMessage{error_type} | Thinking | Loading | NextAction{…} | TokenUsageInfo{total_tokens, model_context_window} | UserAnsweredQuestions`; `ToolStatus = Created | Success | Failed | Denied{reason} | PendingApproval{approval_id} | TimedOut`. TS types auto-generated via ts-rs.
- **Maintenance:** Active, Apache-2.0, VC-backed (Bloop).
- **Copy:** the normalized entry enum as our unified cross-agent event vocabulary; approval status model; executor adapter layout. **Avoid:** whole-platform scope (task management, git ops, relay tunneling).

### 5. overstory — `__references\repos\overstory`
- **Stack:** TypeScript on Bun; SQLite mail system; web UI (`ui/`, React + shadcn-style components.json) at :7321; TUI dashboard.
- **Capture:** `ov hooks install` writes CC hooks into `.claude/settings.local.json`; `src/events/store.ts` + `tailer.ts` + `tool-filter.ts` manage the event stream; headless spawning gives "full structured-event fidelity".
- **PI relevance (why cloned):** `src/runtimes/pi.ts` — complete `AgentRuntime` adapter for the `pi` CLI: model alias expansion (`anthropic/claude-…`), AGENTS.md as instruction file, and `pi-guards.ts` which generates a **PI guard extension** for security because "Pi has no --permission-mode equivalent". 11 runtime adapters total behind one interface (`src/runtimes/types.ts`).
- **Maintenance:** Archived (read-only) May 2026; MIT; successor = warren.
- **Copy:** AgentRuntime interface shape, pi.ts + pi-guards.ts wholesale, event store/tailer. **Avoid:** the orchestration/merge machinery; the repo's own STEELMAN.md warns multi-agent swarms compound errors.

### 6. claude-code-log — `__references\repos\claude-code-log`
- **Stack:** Python, Pydantic models, mistune markdown, Textual TUI, HTML renderer with interactive zoomable timeline.
- **Schema canon (`claude_code_log/models.py`):** typed, field-level CC transcript model: `BaseTranscriptEntry(cwd, version, uuid, timestamp, parentUuid, isSidechain…)`; entry types `user | assistant | system(subtype, level) | summary | ai-title | queue-operation`; content blocks `text | image(base64) | tool_use(id, name, input) | tool_result(tool_use_id, content, is_error) | thinking(thinking, signature)`; `UsageInfo(input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, service_tier, server_tool_use)`. Maintained against real CC versions with migrations dir.
- **Maintenance:** Active. MIT.
- **Copy:** translate models.py to TypeScript/Zod as our CC parser ground truth; timeline UX; detail-level filtering (`full|high|low|minimal|user-only`). **Avoid:** batch-render architecture (we need incremental).

### 7. Claude-Code-Agent-Monitor — `__references\repos\Claude-Code-Agent-Monitor`
- **Stack:** Node/Express 4 + ws + better-sqlite3 (WAL); React 18 + Vite + Tailwind + React Router + D3 + Mermaid; web-push (VAPID); Swagger; Electron wrapper; Docker/K8s/Terraform manifests. README is badge-spam but the code is a complete reference implementation of our exact pattern.
- **Capture:** CC hooks → `scripts/hook-handler.js` → HTTP POST → SQLite → WS broadcast; `scripts/import-history.js` backfills from `~/.claude/projects` JSONL (the hybrid hooks+JSONL approach). Can also spawn/resume CC runs from the dashboard (`dashboard_runs` table).
- **Storage:** `sessions(id, name, status active|completed|error|abandoned, cwd, model, started_at, ended_at, metadata)`, `agents(id, session_id, name, type main|subagent, subagent_type, status working|waiting|completed|error, task, current_tool, parent_agent_id)`, `events(session_id, agent_id, event_type, tool_name, summary, data)`, `token_usage(session_id, model, input/output/cache_read/cache_write)` PK(session_id, model), `model_pricing(model_pattern, *_per_mtok)`, `push_subscriptions`.
- **Copy:** agents table with `current_tool` + status state machine; token_usage-per-model rollup; pricing-as-table; JSONL backfill script. **Avoid:** its kitchen-sink scope (i18n, marketplace, VS Code ext) and trust the code, not the README.

### 8. ccusage — `__references\repos\ccusage`
- **Stack:** Monorepo: `apps/ccusage` (TS CLI) + `rust/crates` (new Rust core) + platform binary packages. Docs site. MCP server mode and statusline output built in.
- **Capture:** Reads CC local JSONL usage data; daily/monthly/weekly/session/5-hour-block reports; per-model cost via LiteLLM pricing db; cache token accounting; offline pricing fallback.
- **Maintenance:** Extremely active (pushed today); 15.9k stars; the de-facto cost standard the community calibrates against.
- **Copy:** cost formulas + block-window logic (match our numbers to ccusage or users will distrust them); statusline integration idea. **Avoid:** CLI-report architecture; license file is custom ("NOASSERTION" per API) — read before lifting code verbatim; prefer reimplementing formulas.

### 9. claude-code-templates — `__references\repos\claude-code-templates` (sparse: cli-tool/src, dashboard/, api/, database/)
- **Stack:** Node/Express + WebSocket + chokidar; vanilla-JS component dashboard (`cli-tool/src/analytics-web/`); separate Astro marketing dashboard at root. Port 3333.
- **Capture:** `analytics/core/FileWatcher` (chokidar on ~/.claude) + `ProcessDetector` (detects running `claude` processes!) + `StateCalculator` (derives live session state), `ConversationAnalyzer`, `SessionAnalyzer`, `AgentAnalyzer`, `DataCache` with performance monitor. Optional Cloudflare tunnel for sharing; mobile chat view; Claude API proxy module.
- **Maintenance:** Very active; 27.9k stars. MIT. Warning: repo contains pathologically nested dirs that break Windows checkout (use sparse checkout; we did).
- **Copy:** ProcessDetector (live "agent is running" signal without hooks), StateCalculator state machine, file-watch debouncing. **Avoid:** vanilla-JS component framework; monolith CLI coupling.

### 10. agent-prism — `__references\repos\agent-prism`
- **Stack:** React 19 + Tailwind 3 + Radix; packages: `types`, `data` (OTel span adapter), `ui` (copy-paste components via degit), storybook, demo-app. By Evil Martians (design pedigree).
- **What it gives us:** `TraceViewer` (trace list + tree + details panel), hierarchical span TreeView with expand/search, timeline bars per span, SpanCard, attribute inspector — exactly the "agent timeline" centerpiece, already responsive. Alpha but MIT and designed to be vendored and restyled (dark premium skin = our job).
- **Copy:** entire ui package as the base of our timeline/trace view; their OTel span adapter shape if we ever ingest OTel. **Avoid:** depending on the npm alpha — vendor the components instead (their own recommended path).

### 11. sniffly — `__references\repos\sniffly`
- **Stack:** Python FastAPI + uvicorn; vanilla JS + Chart.js; aggressive memory cache; share-to-static-site feature (sniffly-site).
- **Capture:** Batch JSONL analysis: `core/processor.py` (parse), `core/stats.py` (aggregate), `core/global_aggregator.py` (cross-project rollup).
- **Distinct value:** error analysis — categorizes where CC makes mistakes (error taxonomy worth mining for our "agent health" panels); instruction-history walkthrough UX; shareable dashboards.
- **Maintenance:** Stale (Aug 2025) — predates many CC format changes; treat parsing as historical reference only. MIT.

### 12. omnara — `__references\repos\omnara`
- **Stack:** FastAPI + Postgres backend (`src/`), React web (`apps/web`), React Native mobile (`apps/mobile`), docker-compose; Apache-2.0.
- **Capture (and the lesson):** wrapped the CC CLI to relay sessions to the cloud; archived because keeping a CLI wrapper alive against CC's release cadence proved infeasible. Their replacement is built on the Claude Agent SDK.
- **Copy:** mission-control product UX (agent fleet feed, agent asks question → human answers from anywhere, push notifications); message/agent-instance data model. **Avoid:** CLI-wrapping as capture; cloud account dependency. The archive notice is the single best cautionary doc in this whole survey.

### 13. claude-code-otel — `__references\repos\claude-code-otel`
- **Stack:** Pure config: docker-compose (OTel Collector, Prometheus, Loki, Grafana), `collector-config.yaml` (OTLP gRPC 4317 / HTTP 4318 → prometheus exporter + Loki otlphttp), `claude-code-dashboard.json` Grafana board, Makefile.
- **Capture:** CC's native telemetry: `CLAUDE_CODE_ENABLE_TELEMETRY=1` + `OTEL_METRICS_EXPORTER=otlp` etc. Gets cost, token, session, tool-decision, LOC metrics + events as logs.
- **Limitations for us:** metrics/logs only — no full payloads, no transcript content, no subagent trees. Right as a *supplement* (org-level metrics), wrong as primary store for a rich UI.
- **Maintenance:** Stale (Jun 2025) but configs still valid. MIT. Copy: collector config + dashboard JSON as our optional "export to Grafana" story.

### 14. Claude-Code-Usage-Monitor — `__references\repos\Claude-Code-Usage-Monitor`
- **Stack:** Python, Rich TUI, pydantic settings.
- **Value:** `core/p90_calculator.py` (P90 session-limit inference), burn-rate + depletion-time predictions, plan models (`plans.py`), cost pricing tables. The math behind "will I hit my limit this block" — directly portable to a web stat card.
- **Maintenance:** Stale (Sep 2025); superseded UX-wise by codeburn/ccusage but the prediction logic remains the cleanest. MIT.

### 15. companion — `__references\repos\companion`
- **Stack:** Go control plane (cmd/, internal/) + React web (`web/`); Dockerfiles for control-plane/dashboard/open-webui; Fly.io + Tailscale deployment.
- **Status:** Pivoted from "Web & Mobile UI for CC/Codex" (that code now in `archived/legacy-companion`) to multi-agent fleet provisioning with Granite memory vaults.
- **Copy:** fleet/agent-registry TOML model (validate → plan → apply loop); Tailscale-private dashboard exposure pattern (relevant to "Docker-hosted but private"). **Avoid:** infra-provisioning scope. MIT.

## Design takeaways

1. **Hybrid capture wins.** Three mechanisms exist: (a) CC hooks → HTTP POST (real-time, lossy on payload depth), (b) `~/.claude/projects` JSONL tailing (complete: thinking, subagents, tokens — but file-watch latency and format drift), (c) CC native OTel (metrics only). The strongest designs combine (a) for liveness + (b) for depth/backfill — hoangsonww does both; agents-observe stores `transcript_path` in the envelope precisely so the server can enrich later. Build: hooks for "agent is doing X now", JSONL sync for history/tokens/subagent trees, OTel export as optional Grafana add-on (lift claude-code-otel configs).
2. **The agents-observe envelope is our Layer-1 contract.** `{agentClass, sessionId, agentId, hookName, cwd, timestamp, payload, _meta, flags}` with per-agent-class adapter libs and a class-neutral server is exactly how we add PI alongside CC: write a `pi.mjs` adapter, never touch the server. PI has an extensions/hooks API and session files; overstory's `pi.ts`/`pi-guards.ts` and splitrail's Pi parser show both integration faces.
3. **SQLite (WAL, better-sqlite3) is the consensus store.** Raw event JSON in a payload column + extracted indexed columns. Steal agentsview's session columns wholesale: file-identity (path/size/mtime/hash) for incremental sync, `data_version` + `parser_malformed_lines` as schema-drift armor, and the derived quality signals (tool_failure/retry counts, edit churn, compaction counts, health_score/grade, outcome+confidence) — those signals ARE the premium dashboard widgets.
4. **Adopt vibe-kanban's `NormalizedEntry` enum as the cross-agent event vocabulary** (UserMessage/AssistantMessage/ToolUse{action_type,status}/Thinking/TokenUsageInfo/ErrorMessage, ToolStatus incl. PendingApproval/Denied/TimedOut). It is proven across 10 agent CLIs and renders naturally as a timeline.
5. **UI stack consensus:** React 19 + Tailwind + Radix + lucide-react + @tanstack/react-virtual (mandatory for event firehoses) + WebSocket push (Hono/Fastify/Express all fine; SSE acceptable). cmdk palette, react-diff-viewer for edits. Vendor agent-prism's TraceViewer/TreeView for the multi-agent timeline and restyle dark. Dark/premium references: agents-observe and tracebook are dark-first; nilbuild/claude-run and codeburn for polish cues.
6. **Feature bar for "mission control", distilled from the field:** live tool-call stream with expandable payloads (PreToolUse→PostToolUse pairing); agent registry with parent/subagent hierarchy and per-agent `current_tool` + status (working/waiting/completed/error); waiting-for-input notification state (pending_notification_ts + web-push); per-turn context-window attribution (claude-devtools' 7 categories — the most differentiated feature seen); cost engine calibrated against ccusage (LiteLLM pricing, cache tokens, 5h blocks, burn-rate prediction from Maciek's p90 math); session history with human-readable names; session replay/share-as-HTML (claude-replay, sniffly) as a later delight.
7. **Docker pattern:** one container, ro-bind-mount each agent's session root (`~/.claude/projects:/agents/claude:ro`), named volume for the SQLite db, loopback bind + Host-header validation (agentsview's DNS-rebinding guard), `--public-url` override for proxied access. Hooks POST to `host.docker.internal:<port>` or the server runs natively with only the UI dockerized.
8. **Anti-patterns (paid for by others):** wrapping the CC CLI (omnara died of it); blocking hooks (agents-observe's async fire-and-forget hook.sh is the fix); trusting CC's JSONL format to stay stable (version-stamp rows, count malformed lines); AGPL contamination (claude-squad — ideas only, no code); README-driven repos (verify in code — hoangsonww's README oversells, though its code is fine); giant observability platforms when a single binary + SQLite serves a local-first product better.

## Assets saved (clone paths)

All depth-1 clones under `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__references\repos\`:

| Path | Repo | Note |
|------|------|------|
| `repos\agents-observe` | simple10/agents-observe | full clone |
| `repos\claude-devtools` | matt1398/claude-devtools | full clone |
| `repos\agentsview` | kenn-io/agentsview | full clone |
| `repos\vibe-kanban` | BloopAI/vibe-kanban | full clone |
| `repos\overstory` | jayminwest/overstory | full clone (archived upstream) |
| `repos\claude-code-log` | daaain/claude-code-log | full clone |
| `repos\Claude-Code-Agent-Monitor` | hoangsonww/Claude-Code-Agent-Monitor | full clone |
| `repos\ccusage` | ryoppippi/ccusage | full clone |
| `repos\claude-code-templates` | davila7/claude-code-templates | **sparse checkout** (cli-tool/src, dashboard, api, database) — full checkout breaks Windows path limits |
| `repos\agent-prism` | evilmartians/agent-prism | full clone |
| `repos\sniffly` | chiphuyen/sniffly | full clone |
| `repos\omnara` | omnara-ai/omnara | full clone (archived upstream) |
| `repos\claude-code-otel` | ColeMurray/claude-code-otel | full clone |
| `repos\Claude-Code-Usage-Monitor` | Maciek-roboblog/Claude-Code-Usage-Monitor | full clone |
| `repos\companion` | The-Vibe-Company/companion | full clone (legacy CC web UI in `archived/legacy-companion`) |
