# 07 — Local Data Sources: Ground Truth (Windows 11, 2026-06-10)

Recon of what is observable TODAY from Claude Code (v2.1.170, `C:\Users\Tony Baloney\.local\bin\claude.exe`) and PI (`@earendil-works/pi-coding-agent` v0.78.1, `C:\nvm4w\nodejs\node_modules\@earendil-works\pi-coding-agent`). All schemas verified against live local files; content redacted, structure only.

---

## CC observable surfaces

| Surface | Mechanism | Key fields | Latency | Integration effort |
|---|---|---|---|---|
| **Hooks** (`~\.claude\settings.json`) | CC spawns `command` per event, JSON payload on stdin. Events supported by installed binary (extracted from claude.exe): `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `Notification`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `TaskCompleted`, `TeammateIdle` | `session_id`, `transcript_path`, `cwd`, `hook_event_name` + per-event (`tool_name`, `tool_input`, `trigger`…) | Real-time push, synchronous with agent loop | **Low** — add entries to settings.json; POST shim already proven locally (orca, see below) |
| **Transcripts** `~\.claude\projects\<cwd-slug>\<sessionId>.jsonl` | Append-only JSONL, one file per session; tailable | Per line: `type`, `uuid`, `parentUuid`, `sessionId`, `timestamp` (ISO), `cwd`, `gitBranch`, `version`, `isSidechain`, `entrypoint`, `message{model, content[], usage{...}}` | Appended per message (~instant); watcher adds 250–500 ms | **Medium** — tailer + session-file discovery + schema drift handling |
| **Subagent transcripts** `~\.claude\projects\<slug>\<sessionId>\subagents\agent-*.jsonl` + `agent-*.meta.json` | Same JSONL schema per subagent; meta.json = `{agentType, description, name, toolUseId}` | Full per-subagent message stream incl. usage | Same as transcripts | **Medium** — same tailer, watch subdirectory |
| **Tool results overflow** `~\.claude\projects\<slug>\<sessionId>\tool-results\toolu_*.txt` | Large tool outputs spilled to disk | Raw text keyed by tool_use_id | On large tool result | Low (lazy fetch on demand) |
| **Live session registry** `~\.claude\sessions\<pid>.json` | One JSON per running CC process, continuously rewritten | `pid`, `sessionId`, `cwd`, `kind`, `status`, `entrypoint`, `peerProtocol`, `procStart`, `startedAt`, `updatedAt`, `version` | Updated while session active; poll 1–5 s | **Trivial** — poll directory = instant "what's running now" |
| **Task list** `~\.claude\tasks\<sessionId>\N.json` (+ `.lock`) | One JSON per todo item (replaces legacy `todos\` — that dir does NOT exist on this install) | `id`, `subject`, `description`, `activeForm`, `status` (`pending\|in_progress\|completed`), `blocks[]`, `blockedBy[]` | Rewritten on TodoWrite | **Trivial** — poll/watch |
| **Prompt history** `~\.claude\history.jsonl` (2.8 MB) | Append per user prompt, global across projects | `display`, `pastedContents`, `project`, `sessionId`, `timestamp` | On prompt submit | Trivial — tail |
| **statusLine stdin** (settings.json `statusLine.command`) | CC pushes JSON to the statusline process on conversation updates | `transcript_path`, `cwd`, `model{id, display_name}`, `context_window{context_window_size, current_usage{input_tokens, cache_creation_input_tokens, cache_read_input_tokens}}` (verified in claude-hud 0.0.4 `src\types.ts`) | ~per message, throttled | Low — wrap existing statusline command to also POST (sneaky but invasive; claude-hud already occupies it) |
| **file-history** `~\.claude\file-history\<sessionId>\<hash>@vN` | Full file-content snapshots for rewind | Raw file blobs, versioned | On edit | Low value for dashboard; size hazard, skip |
| **shell-snapshots** `~\.claude\shell-snapshots\snapshot-bash-*.sh` | Bash env snapshot per shell spawn | Shell functions/env | Per bash session | Skip |
| **statsig** `~\.claude\statsig\` | Empty on this machine (0 entries) | — | — | N/A |

Notes:
- Transcript line `type` values observed in a live session file: `user`, `assistant`, `attachment`, `ai-title`, `last-prompt`, `mode`, `permission-mode`, `queue-operation`, `file-history-snapshot`. (No `summary` line in this sample; older sessions may differ.)
- **No `costUSD` field** anywhere in v2.1.170 transcript lines — cost must be computed from `message.usage` token counts + model pricing.
- `~\.claude\metrics\costs.jsonl` exists but contains a single stale 2026-05-14 entry from a third-party statusline tool; not a CC core surface.
- Hooks config on this machine already fans **6 event types** (`UserPromptSubmit`, `Stop`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, matcher `*`) to `C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd`, plus `PreCompact` to a local python exporter — our dashboard hook will coexist (multiple hooks per event are allowed as array entries).

### Prior art on this machine: the orca hook (exactly our architecture)
`C:\Users\Tony Baloney\.orca\agent-hooks\claude-hook.cmd`:
- Reads entire stdin, wraps it as `{paneKey, tabId, worktreeId, env, version, payload: <parsed hook JSON>}`
- POSTs to `http://127.0.0.1:%ORCA_AGENT_HOOK_PORT%/hook/claude` with header `X-Orca-Agent-Hook-Token`
- **Env-gated no-op**: exits 0 silently when env vars absent → zero cost outside orca panes
- Forces UTF-8 (no BOM), `catch {}` swallows network errors → never blocks the agent
- Uses `127.0.0.1` explicitly, never `localhost`

---

## PI observable surfaces

| Surface | Mechanism | Key fields | Latency | Integration effort |
|---|---|---|---|---|
| **Extension API** (`.pi\extensions\*.ts` project / `~\.pi\agent\extensions\*.ts` global) | `export default function (pi: ExtensionAPI)`; `pi.on(event, handler)` in-process | Full event set (below), `ctx.ui` widgets, mutable tool args/results | In-process, zero latency | **Low** — `json-stream.ts` prototype already exists locally (see below) |
| **`pi --mode json`** | All session events as JSON lines on stdout | Event union below; first line `{"type":"session","version":3,"id","timestamp","cwd"}` | Real-time stream | Low if dashboard spawns pi; N/A for observing independently launched TUI sessions |
| **`pi --mode rpc`** | JSONL commands on stdin, responses + events on stdout; strict LF framing | 29-command vocabulary (below) incl. `get_session_stats` | Real-time, bidirectional (control plane!) | Medium — dashboard can drive/steer PI, not just observe |
| **Session files** `~\.pi\agent\sessions\--<cwd-slug>--\<timestamp>_<uuid>.jsonl` | Append-only JSONL, tree via `id`/`parentId` | `type`: `session`, `model_change`, `thinking_level_change`, `message`; assistant msgs carry full `usage` incl. **cost** | Appended live during session | Medium — tail + slug discovery |
| **SDK** (`AgentSession` from `@earendil-works/pi-coding-agent`) | Embed agent directly in Node app | Everything | — | High; only for a built-in runner feature |

### Extension event vocabulary (docs\extensions.md, installed v0.78.1)
Lifecycle order (verbatim from docs §Events):
- Session: `session_start` (reason: startup|reload|new|resume|fork), `session_before_switch`, `session_before_fork`, `session_before_compact`, `session_compact`, `session_before_tree`, `session_tree`, `session_shutdown` (reason: quit|reload|new|resume|fork), `resources_discover`
- Agent: `before_agent_start` (prompt, systemPrompt — mutable), `agent_start`, `agent_end {messages}`, `turn_start {turnIndex, timestamp}`, `turn_end {turnIndex, message, toolResults}`
- Messages: `message_start {message}`, `message_update {message, assistantMessageEvent}` (assistant streaming only), `message_end {message}` (can replace message — incl. patching `usage.cost`)
- Tools: `tool_execution_start {toolCallId, toolName, args}`, `tool_call {toolName, toolCallId, input}` (**blockable**: return `{block:true, reason}`; `input` mutable), `tool_execution_update {+partialResult}`, `tool_result {toolName, toolCallId, input, content, details, isError}` (**mutable**, middleware-chained), `tool_execution_end {toolCallId, toolName, result, isError}`
- Provider: `context` (mutable message list), `before_provider_request {payload}`, `after_provider_response {status, headers}` (rate-limit visibility!)
- Model: `model_select {model, previousModel, source}`, `thinking_level_select`
- Input: `input {text, images, source: interactive|rpc|extension, streamingBehavior}` (intercept/transform/handle), `user_bash {command, cwd}`

### ctx.ui widget API (docs\extensions.md §Custom UI)
`notify(msg, "info"|"warning"|"error")` · `select/confirm/input/editor` (dialogs, `{timeout}` countdown + AbortSignal) · `setStatus(key, text)` (footer) · `setWorkingMessage/setWorkingVisible/setWorkingIndicator` · `setWidget(key, lines | (tui, theme) => Component, {placement: "belowEditor"})` · `setFooter(factory)` · `setTitle` · `setEditorText/getEditorText/pasteToEditor` · `addAutocompleteProvider` · `setToolsExpanded` · `setEditorComponent` · theme: `ctx.ui.theme.fg("accent", text)`, `getAllThemes/setTheme`.

Other ExtensionAPI: `registerTool`, `registerCommand`, `registerFlag`, `registerShortcut`, `sendMessage`, `sendUserMessage`, `appendEntry(customType, data)` (write custom entries into the session file — useful for dashboard correlation IDs), `setSessionName/getSessionName`, `setLabel`, `registerMessageRenderer`, `exec`, `get/setActiveTools`, `setModel`, `get/setThinkingLevel`, `registerProvider`.
Context: `ctx.cwd`, `ctx.sessionManager`, `ctx.model`, `ctx.signal`, `ctx.isIdle()`, `ctx.abort()`, `ctx.getContextUsage()`, `ctx.compact()`, `ctx.getSystemPrompt()`, `ctx.hasUI`, `ctx.mode`.

### `--mode json` event union (docs\json.md)
`AgentSessionEvent = AgentEvent | queue_update {steering[], followUp[]} | compaction_start {reason} | compaction_end {reason, result, aborted, willRetry} | auto_retry_start {attempt, maxAttempts, delayMs, errorMessage} | auto_retry_end {success, attempt, finalError}` (+ `extension_error` listed in rpc.md events table).
`AgentEvent`: `agent_start` · `agent_end {messages}` · `turn_start` · `turn_end {message, toolResults}` · `message_start {message}` · `message_update {message, assistantMessageEvent}` · `message_end {message}` · `tool_execution_start {toolCallId, toolName, args}` · `tool_execution_update {+partialResult}` · `tool_execution_end {toolCallId, toolName, result, isError}`.

**Known log-explosion issue (confirmed structurally):** each `message_update` line embeds the **entire accumulated message object** plus one delta (`assistantMessageEvent`: `start`, `text_start`, `text_delta`, `text_end`, `thinking_start/delta/end`, `toolcall_start/delta/end`, `done {reason: stop|length|toolUse}`, `error {reason: aborted|error}`). For an N-token response that is ~N lines of O(N) bytes ⇒ O(N²) output. Historical session dumps in `E:\Workspace.Dev.ClaudeCode.Environments\PI\__docs\0*.txt` show every local JSON-mode consumer special-casing `if (type === "message_update")` to drop/throttle. **Dashboard rule: subscribe to `message_end`/`turn_end`, never persist raw `message_update`.**

### `--mode rpc` command vocabulary (docs\rpc.md)
`prompt` (+images) · `steer` · `follow_up` · `abort` · `new_session` · `get_state` · `get_messages` · `set_model` · `cycle_model` · `get_available_models` · `set_thinking_level` · `cycle_thinking_level` · `set_steering_mode` · `set_follow_up_mode` · `compact` · `set_auto_compaction` · `set_auto_retry` · `abort_retry` · `bash` · `abort_bash` · `get_session_stats` · `export_html` · `switch_session` · `fork` · `clone` · `get_fork_messages` · `get_last_assistant_text` · `set_session_name` · `get_commands`. Optional `id` for request/response correlation. Framing: LF-only JSONL (Node `readline` is non-compliant — splits on U+2028/U+2029). Extension UI requests also surface over stdout in RPC mode (rpc.md §Extension UI Protocol).

`get_session_stats` response data (dashboard-ready): `{sessionFile, sessionId, userMessages, assistantMessages, toolCalls, toolResults, totalMessages, tokens{input, output, cacheRead, cacheWrite, total}, cost, contextUsage{tokens, contextWindow, percent}}`.

### Local extensions worth copying (E:\Workspace.Dev.ClaudeCode.Environments\PI\.pi\extensions\)
- **`json-stream.ts`** — 150-line NDJSON observability feed: subscribes `session_start`, `input`, `message_end` (assistant text only), `tool_call`, `tool_result` (500-byte preview cap + byte count), `session_shutdown` (turn/tool counts, duration); `appendFileSync` per event, errors swallowed. **This is ~80% of the PI side of the dashboard — change `appendFileSync` to a fire-and-forget `fetch POST` and it's done.**
- **`session-log.ts`** — markdown sibling of json-stream.
- **`team-manager.ts`** (lines 660–758) — widget patterns: module-level `widgetCtx` refreshed on `session_start` (survives forks); `turn_end` listener re-renders; persistent panel via `ctx.ui.setWidget("team-manager", (tui, theme) => ({render(width), invalidate()}), {placement:"belowEditor"})` with a **live-reading render closure** (re-reads an events.jsonl ledger on every redraw); scrollback updates via `ctx.ui.notify`. Also a global copy at `~\.pi\agent\extensions\team-manager.ts`.
- **`obsidian-dumper.ts`** — triple-registration pattern (`registerFlag` + `registerCommand` + `registerTool`) so a capability is reachable from CLI flag, slash command, and LLM tool.
- Extensions import `@mariozechner/pi-coding-agent` (legacy name); the installed loader (`dist\core\extensions\loader.js`) aliases both `@mariozechner/*` and `@earendil-works/*` to bundled modules — old imports keep working.

---

## Recommended integration points (ranked)

### 1. CC hooks → HTTP POST (primary for CC)
Add to `~\.claude\settings.json` (alongside existing orca hooks — arrays compose): a `.cmd`/PowerShell shim per event POSTing stdin JSON to `http://127.0.0.1:<dashport>/ingest/cc`.
- **Pros:** push, real-time, structured (`session_id`, `transcript_path`, `cwd`, `tool_name`, `tool_input`); 14 event types incl. `SubagentStart/Stop`, `TaskCompleted`, `PermissionRequest` (the ONLY pre-approval signal — a "waiting for permission" dashboard state is impossible from transcripts alone); `transcript_path` in every payload lets the server lazily deep-read; architecture already proven in production on this machine by orca's hook.
- **Cons:** synchronous with the agent loop — must be fire-and-forget with `catch {}` and exit 0 always; per-event process spawn (cmd→powershell ≈ 200–500 ms; `PreToolUse` fires per tool call — consider a single compiled/node shim or `start /b`); hook payloads carry **no token usage** → pair with transcript tailing for cost.

### 2. PI extension → HTTP POST (primary for PI)
Drop a global extension in `~\.pi\agent\extensions\dashboard-feed.ts` (covers every project) cloned from `json-stream.ts`, replacing file append with `fetch("http://127.0.0.1:<dashport>/ingest/pi", {method:"POST", body, signal})` fire-and-forget.
- **Pros:** in-process (no spawn cost), richest data of any surface (assistant `message.usage` includes computed `cost.total`; `after_provider_response` exposes HTTP status/rate-limit headers; `tool_call` sees args pre-execution and can even block); bidirectional bonus — same extension can render a `ctx.ui.setWidget` status panel ("dashboard connected", live counters); `pi.appendEntry` can stamp correlation IDs into the session file.
- **Cons:** never forward raw `message_update` (log explosion — emit on `message_end`/`turn_end` only); extension code runs with full user permissions; loaded per session start (no retroactive visibility); must keep handler failures swallowed or the agent surfaces `extension_error`.

### 3. JSONL tailing (fallback + backfill, both runtimes)
Watcher over `~\.claude\projects\**\*.jsonl` (+ `<sessionId>\subagents\*.jsonl`), `~\.claude\sessions\*.json` (liveness), `~\.claude\tasks\**\*.json` (todos), `~\.pi\agent\sessions\**\*.jsonl`.
- **Pros:** zero agent-side configuration; works retroactively (full history/backfill, cost recomputation); survives hook/extension misconfig; subagent trees and tool results only exist here; CC's own claude-hud statusline derives running tools/agents/todos by tailing transcripts — proving viability.
- **Cons:** Windows `fs.watch` is unreliable for appends on some FS setups → use polling (chokidar `usePolling`, 250–500 ms); schema undocumented and version-drifting (every CC line carries `version` — log it); per-session file discovery + slug↔path mapping is lossy; cannot see permission-prompt waits or pre-tool state.

**Verdict: hybrid.** Hooks (CC) + extension (PI) as push channels for liveness; tailer as the durable source of truth for usage/cost/backfill. RPC mode is a later "control plane" upgrade (steer/abort/fork PI sessions from the dashboard).

---

## Schemas (field-level, redacted)

### CC transcript line — `assistant` (v2.1.170)
```jsonc
{
  "type": "assistant",
  "uuid": "<uuid>", "parentUuid": "<uuid>", "requestId": "req_…",
  "sessionId": "<uuid>", "timestamp": "2026-06-10T…Z",
  "cwd": "E:\\…", "gitBranch": "", "version": "2.1.170",
  "isSidechain": false, "userType": "external", "entrypoint": "cli",
  "attributionSkill": "<skill-name?>",            // optional
  "message": {
    "id": "msg_…", "type": "message", "role": "assistant",
    "model": "claude-fable-5[1m]",
    "content": [ /* blocks: {type:"text",text} | {type:"thinking",thinking,signature}
                    | {type:"tool_use",id,name,input,caller} */ ],
    "stop_reason": "…", "stop_sequence": null, "stop_details": null,
    "usage": {
      "input_tokens": 0, "output_tokens": 0,
      "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0,
      "cache_creation": {"ephemeral_1h_input_tokens": 0, "ephemeral_5m_input_tokens": 0},
      "server_tool_use": {"web_search_requests": 0, "web_fetch_requests": 0},
      "service_tier": "…", "inference_geo": "…", "speed": "…",
      "iterations": [{"type":"…","input_tokens":0,"output_tokens":0,
                      "cache_read_input_tokens":0,"cache_creation_input_tokens":0,
                      "cache_creation":{…}}]
    },
    "diagnostics": null
  }
}
```

### CC transcript line — `user` carrying a tool result
```jsonc
{
  "type": "user", "uuid": "…", "parentUuid": "…", "promptId": "…",
  "sessionId": "…", "timestamp": "…", "cwd": "…", "version": "2.1.170",
  "isSidechain": false, "sourceToolUseID": "toolu_…", "sourceToolAssistantUUID": "…",
  "message": {"role": "user",
              "content": [{"type": "tool_result", "tool_use_id": "toolu_…", "content": "<redacted>"}]},
  "toolUseResult": {"success": true, "commandName": "<tool-specific metadata>"}
}
// plain prompts instead carry: isMeta, permissionMode, promptSource, message.content[{type:"text"}]
```
Other line types: `ai-title {aiTitle, sessionId}` · `last-prompt {leafUuid, sessionId}` · `mode {mode}` · `permission-mode {permissionMode}` · `queue-operation {operation, content, timestamp}` · `attachment {attachment,…}` · `file-history-snapshot {messageId, snapshot, isSnapshotUpdate}`.

### CC subagent meta — `subagents\agent-<id>.meta.json`
```json
{"agentType": "general-purpose", "description": "<redacted>", "name": "<agent-name>", "toolUseId": "toolu_…"}
```

### CC hook stdin (verified via local `hooks\precompact-export.py` + orca shim)
```jsonc
{ "session_id": "<uuid>", "transcript_path": "C:\\Users\\…\\projects\\<slug>\\<id>.jsonl",
  "cwd": "<project dir>", "hook_event_name": "PreToolUse",
  // event-specific extras, e.g. PreCompact: "trigger": "manual|auto"
  // PreToolUse/PostToolUse: "tool_name", "tool_input", …
}
```

### CC statusLine stdin (verified in claude-hud 0.0.4 `src\types.ts`)
```jsonc
{ "transcript_path": "…", "cwd": "…",
  "model": {"id": "…", "display_name": "…"},
  "context_window": {"context_window_size": 200000,
    "current_usage": {"input_tokens": 0, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}} }
```

### CC live registry — `~\.claude\sessions\<pid>.json`
`{pid, sessionId, cwd, kind, status, entrypoint, peerProtocol, procStart, startedAt, updatedAt, version}`

### CC task item — `~\.claude\tasks\<sessionId>\1.json`
```json
{"id": "1", "subject": "<redacted>", "description": "<redacted>",
 "activeForm": "<redacted>", "status": "in_progress", "blocks": [], "blockedBy": []}
```

### CC prompt history line — `~\.claude\history.jsonl`
`{display, pastedContents, project, sessionId, timestamp}` (one per submitted prompt, global)

### PI session file — `~\.pi\agent\sessions\--<slug>--\<ts>_<uuid>.jsonl` (sampled, v3)
```jsonc
{"type":"session","version":3,"id":"<uuid>","timestamp":"…","cwd":"…"}            // line 1 header
{"type":"model_change","id":"…","parentId":"…","timestamp":…,"provider":"…","modelId":"…"}
{"type":"thinking_level_change","id":"…","parentId":"…","thinkingLevel":"…"}
{"type":"message","id":"…","parentId":"…","timestamp":…,
 "message":{"role":"user","content":"<redacted>","timestamp":…}}
{"type":"message","id":"…","parentId":"…",
 "message":{"role":"assistant","api":"…","provider":"…","model":"…",
            "responseId":"…","responseModel":"…","content":[…],"stopReason":"stop",
            "usage":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"totalTokens":0,
                     "cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}}}}
```
Tree structure via `id`/`parentId` (branching in-place). Extended roles: `toolResult {toolCallId, toolName, content, details, isError}`, `bashExecution {command, output, exitCode, cancelled, truncated}`, `custom` (v3 rename of `hookMessage`), `branchSummary`, `compactionSummary`. **PI assistant usage includes pre-computed `cost` — no pricing table needed (unlike CC).**

### PI json-stream.ts emitted feed (local prototype, per-event NDJSON)
`{ts, type: session_start|user_turn|assistant_turn|tool_call|tool_result|tool_error|session_end, session_id, agent, model, cwd | text | id, tool, params | ok, output_preview(≤500B), output_bytes | turn_count, tool_call_count, duration_sec}`

---

## Windows / runtime gotchas

1. **Quote hook paths with spaces.** `C:/Users/Tony Baloney/...` unquoted splits at the space (known past incident here: an unquoted hook path spawned a wrong command and left an orphan file). Correct local pattern from settings.json: `"command": "\"C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd\""` — escaped quotes, forward slashes are fine.
2. **`localhost` vs `127.0.0.1` (undici/Node ≥17).** Node returns resolver-order DNS results; `localhost` often resolves to `::1` first. A dashboard daemon binding only `127.0.0.1` makes `fetch("http://localhost:…")` from hooks/extensions fail or hang (undici fallback behavior varies by version) — a silent-fail class of bug. Rules: server binds dual-stack (or both `127.0.0.1` and `::1`); clients always target `http://127.0.0.1:<port>` explicitly. Orca's production hook hardcodes `127.0.0.1`. Docker: published ports bind `0.0.0.0` (fine); container→host calls use `host.docker.internal`.
3. **Hook spawn overhead.** `.cmd` → `powershell -NoProfile` costs ~200–500 ms per event, and `PreToolUse`/`PostToolUse` with matcher `*` fire on every tool call. Keep the shim minimal, fire-and-forget, swallow all errors, `exit /b 0` unconditionally (orca pattern). For high-frequency events prefer a tiny node/compiled shim or skip Pre/PostToolUse and rely on transcript tailing.
4. **Encoding/framing.** Force UTF-8 without BOM in PowerShell shims (orca does `[Console]::InputEncoding=$utf8`). PI RPC requires LF-only JSONL; Node `readline` is non-compliant (splits U+2028/U+2029).
5. **Slug mapping is lossy.** CC: `E:\Workspace.Dev.X\Y` → `E--Workspace-Dev-X-Y` (dots and backslashes both become `-`). PI: `--E--Workspace.Dev.X-Y--` (keeps dots, `\`→`-`). Dashboard needs a slug↔path resolver; prefer reading `cwd` from line payloads (both runtimes embed it) over decoding slugs.
6. **Legacy dirs differ from docs:** no `~\.claude\todos\` on 2.1.170 (use `tasks\<sessionId>\`); `statsig\` empty; `logs\session-registry.log` stale. Always probe at startup.
7. **PI launcher:** `pi` resolves to `C:\nvm4w\nodejs\pi.ps1` (nvm4w shim). Services spawning PI should call `node C:\nvm4w\nodejs\node_modules\@earendil-works\pi-coding-agent\dist\cli.js` or `cmd /c pi`.
8. **PI extension import alias:** legacy `@mariozechner/pi-coding-agent` imports still resolve (loader alias in `dist\core\extensions\loader.js`) — existing local extensions work unchanged on 0.78.1.
9. **file-history blobs** are full file snapshots per version — can be large; don't recursively index them into the dashboard DB.
10. **statusLine is occupied** by claude-hud (`bash -c` + bun, itself a Git-Bash dependency); piggybacking a POST there means wrapping that command — possible but fragile, treat as optional.

---

## Source citations (local)
- `C:\Users\Tony Baloney\.claude\settings.json` — hooks + statusLine config shapes
- `C:\Users\Tony Baloney\.claude\projects\E--Workspace-Dev-ClaudeCode-Brainstorming-CreatingADashboard\3fc4ce78-….jsonl` (+ `\subagents\`, `\tool-results\`) — transcript schema
- `C:\Users\Tony Baloney\.claude\hooks\precompact-export.py` — hook stdin contract
- `C:\Users\Tony Baloney\.orca\agent-hooks\claude-hook.cmd` — hook→HTTP POST prior art
- `C:\Users\Tony Baloney\.claude\plugins\cache\claude-hud\claude-hud\0.0.4\src\types.ts` — statusLine stdin schema
- `C:\nvm4w\nodejs\node_modules\@earendil-works\pi-coding-agent\docs\{extensions,json,rpc,session-format}.md` — PI contracts (v0.78.1)
- `C:\Users\Tony Baloney\.pi\agent\sessions\--E--Workspace.Dev.Pipelines-autoResearch--\2026-05-23T15-30-50-294Z_….jsonl` — PI session sample
- `E:\Workspace.Dev.ClaudeCode.Environments\PI\.pi\extensions\{json-stream,team-manager,obsidian-dumper,session-log}.ts` — extension patterns
