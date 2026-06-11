# 00 — Research Synthesis & Decision Log

Date: 2026-06-10. Inputs: 8 parallel research passes (`01`–`08` in this folder), 21 cloned repos in `__references\repos\`, 40+ saved articles/pages in `__references\articles\`, cross-project memories, and local ground-truth recon of CC v2.1.170 + PI v0.78.1 on this machine.

The product this synthesis feeds: **Argus** — a web-based, Docker-hosted observability deck ("mission control") for locally running Claude Code and PI agents. Full design: `__solutions\argus\design\DESIGN.md`.

---

## 1. The strategic frame (why this, why now)

- **Anthropic converged on the same product** — `claude agents` Agent View (May 2026) groups sessions *Needs input → Working → Completed* with AI one-line summaries. But it is terminal-only, single-machine, CC-only, and hides subagents. A web deck across **CC + PI** with subagent trees is the open gap. (01-x-com)
- **HTTP-push observability is first-party blessed**: Anthropic engineer publicly invites localhost web apps fed by hooks; hooks reference now documents a native `type: "http"` handler. (01, 06)
- **PI has zero dashboards** — first-mover lane; the PI community explicitly prefers "web server + PWA" over Electron. (01, 02)
- **Nobody sells a polished mission control.** Paywalled "agent OS" products are courses/templates; real dashboards are OSS. Two funded orchestration dashboards (Terragon, Vibe Kanban/Bloop) died in 2026 — local-first/self-hosted is the right posture, not a missed business. (05)

## 2. Architecture consensus (independent sources agree)

Three research angles (github, local recon, vault) independently produced the same architecture:

```
CC hooks ──(async POST)──┐
PI extension ─(batch POST)─┤→ Ingest API → SQLite (WAL, system of record) → SSE → Web UI
JSONL tailer ─(RO mounts)──┘                    ↑ idempotent (source, session_id, seq)
```

- **Hybrid capture wins**: hooks/extension for real-time liveness; transcript tailing for depth (usage tokens, thinking, subagent trees) and backfill. Hook payloads carry no token usage; transcripts carry no permission-wait signal — each covers the other's blind spot. (03 §takeaway-1, 07 §verdict)
- **CC transcripts auto-prune (~30 days)** → our SQLite is the durable system of record, not a cache. (08 §14)
- **The tailer alone gives zero-config value**: RO bind mounts of `~\.claude` + `~\.pi\agent` light up history + liveness without touching any agent config. Push integrations are an upgrade, not a prerequisite. (02 §13, 03 agentsview pattern)
- **Never wrap the CLI** (omnara died of it); never block hooks (sync hooks throttle every tool call; budget ≤200ms, async). (03 §cautions, 08 §10)

## 3. Locked decisions (D-log)

| # | Decision | Why (provenance) |
|---|----------|------------------|
| D1 | **Name: Argus** (the hundred-eyed watchman); port **27487** ("ARGUS" on a phone keypad), loopback-published | identity + memorable ops |
| D2 | Server: **Bun + Hono + bun:sqlite (WAL)**, one container, serves API + SSE + static UI | disler's two proven stacks (04), agents-observe (03), no framework sprawl |
| D3 | Frontend: **React 19 + Vite + Tailwind v4 + Radix**, @tanstack/react-virtual, vendored agent-prism trace components, custom canvas pulse chart | field consensus (03 §5), agent-prism is MIT + built to vendor |
| D4 | Transport: **SSE with named events + monotonic cursor (SQLite rowid) + Last-Event-ID resume**; REST snapshot on load | vault prescriptive §16-17 (08), disler's own WS→SSE migration (04); gapless replay fixes his documented reconnect gap; HITL later needs only a POST |
| D5 | Canonical envelope modeled on **disler's PI wire format** (event_id, seq, 24-kind enum) extended with `source: cc\|pi`; CC hooks + PI events both map into it via adapters | 04 §improve-1, 03 agents-observe adapter pattern, vibe-kanban NormalizedEntry (03) |
| D6 | Storage: **raw payload JSON + hoisted indexed columns**, `json_extract` rollups, additive migrations, `data_version` + malformed-line counters, COALESCE upserts on sessions | disler schema philosophy (04), agentsview drift armor (03) |
| D7 | Status machine: **needs_you / working / idle / done / error** with hook-primary signals + timeout fallbacks (5s/60s/5min) when only tailer data exists | claude-code-ui state machine via vault (08 §13, §22), Anthropic agent-view grouping (06), reddit #1 demand (02 §2) |
| D8 | Cost engine: **PI = reported cost (trust runtime); CC = computed** from usage × versioned pricing table; cache classes priced separately; **5h-block math parity-tested against ccusage**; provenance label (reported/computed/hypothetical) on every figure | 07 (no costUSD in CC transcripts), 02 §4 (accuracy skepticism), ccusage as community calibration standard (03) |
| D9 | Context gauge: derived from latest assistant `usage` vs model context-window map; thresholds amber 80% / red 90% | 02 §3 (most-demanded metric), claude-hud derivation (07) |
| D10 | Design language: **charcoal OKLCH ladder (hue 265), ONE brand gradient (ember #D97757 → violet #8B5CF6 — CC and PI's hues fused), status colors separate, Geist + Geist Mono, broadcast liveness** (LiveDot ping, 4px StatusStrip, blinking tool cursor, shimmer stat cards, ◐◓◑◒ spinner), dark only | 05 §recipe (Archon V2 + opcode + Warp synthesis) |
| D11 | Views: **Fleet (attention-first landing) / Live Tail (pulse chart + virtualized stream) / Session detail (Transcript + Timeline + Tree + Context tabs) / Usage (opcode 5-tab structure) / Status** | 06 §teardowns (tree+timeline+transcript triad), 02 §1 glanceability, 05 §7 |
| D12 | Docker: single service + named volume for DB + **RO bind mounts** of `~\.claude` and `~\.pi\agent`; chokidar **usePolling** (bind-mount inotify is unreliable on Docker Desktop); healthcheck `/healthz`; batch set per house convention (start/stop/logs/dev/clean/teardown + seed-demo + installers) | 03 §7 agentsview mount pattern, house `.bat` ops convention memory, 08 §24-26 |
| D13 | Privacy: loopback bind, optional `X-Argus-Token`, byte-aware truncation caps (32KB), `ARGUS_REDACT_CONTENT=1` flag, **zero external calls, zero LLM calls by default** (AI summaries are a Phase-2 opt-in) | 02 §8-9 (trust is existential, don't burn tokens), 08 §7, disler truncation constants (04) |
| D14 | **In-harness API**: every read the UI makes is a plain documented HTTP endpoint so agents themselves can query their own telemetry | vault doctrine (08 §1-2) — dashboard as part of the agent loop, not just a viewer |
| D15 | Build boundary: I install nothing outside the project; **installers ship as batch files for Tony to run**; the tailer's RO mounts make the deck useful with zero installs | user instruction + 02 §13 zero-config |

## 4. Conflicts resolved

1. **Hook events: docs say 29, local binary confirms 14.** Design targets the locally-verified 14 (SessionStart/End, UserPromptSubmit, Pre/PostToolUse, PostToolUseFailure, PermissionRequest, Notification, Stop, SubagentStart/Stop, PreCompact, TaskCompleted, TeammateIdle); installer writes only events the installed binary supports; extra doc events are forward-compatible upgrades. (06 vs 07)
2. **WS vs SSE**: WS (disler CC, agents-observe) vs SSE (disler PI, vault weight). → SSE + cursor resume (D4). Bidirectionality isn't needed in V1; reconnect semantics are.
3. **Content capture default**: vault says metadata-only default (08 §7); reddit says "enable every hook possible" locally (02 §6). → Full local capture ON by default (single-dev, loopback-only) with a one-flag redaction mode + caps; documented loudly. The trust requirement is about *leaving the machine*, which never happens.
4. **Statusline tee** (only live rate-limit % source) conflicts with claude-hud already occupying statusLine. → Deferred to Phase 2 as an optional wrapper; context gauge derives from transcripts instead.
5. **Python vs node hook shim**: vault latency table (bash 10-20ms / node 50-200ms / python 200-400ms) + house orca prior art (cmd→powershell) → node single-file shim + `async: true`, with native `type:"http"` hooks if the installed CC supports them (probe at install).

## 5. What we deliberately deferred (Phase 2+ seeds for the grill)

HITL approve/deny round-trip (disler has prior art) · OTLP ingest endpoint (claude-code-otel configs saved) · statusline tee for rate-limit gauges · claude-devtools-style 7-category context attribution · session replay/share-as-HTML export · desktop/web-push alerting · multi-machine aggregation (top recurring unmet ask) · PI RPC control plane (steer/abort/fork from the deck) · personality layer (tamagotchi mood — adoption fuel per reddit, kept tasteful/optional) · retention pruning UI.

## 6. Source index

| Doc | Angle | Heavyweight finds |
|---|---|---|
| `01-x-com.md` | X.com (priority) | Anthropic Agent View; first-party HTTP-hook blessing; cost-anxiety tool family; "observe, don't wrap" |
| `02-reddit.md` | Reddit | glanceability doctrine; needs-you + context-fuel as top metrics; trust/no-telemetry bar; PWA preference |
| `03-github-repos.md` | GitHub (15 clones) | agents-observe envelope; agentsview schema armor; vibe-kanban NormalizedEntry; agent-prism components; omnara postmortem |
| `04-indydevdan.md` | IndyDevDan | both blueprints dissected field-by-field (CC hooks stack + PI extension stack); UI vocabulary; philosophy quotes |
| `05-agent-os-designs.md` | Agent-OS products | the "sexy recipe": Archon V2 tokens, opcode luxury, Warp density; paywall reality check |
| `06-articles-otel.md` | Docs/standards | verbatim hook payloads (29-event table); OTel metrics/events/traces; gen_ai.* alignment verdict; product UI teardowns |
| `07-local-data-sources.md` | Local ground truth | the 14 live hook events; orca hook prior art; PI extension API + json-stream.ts; sessions/<pid>.json registry; schemas verified on disk |
| `08-obsidian-vault.md` | Obsidian vault | 27 prescriptive rules; pi-telemetry heartbeats; claude-code-ui timeout state machine; in-harness doctrine; ~95 mirrored repos incl. 4 near-versions of this product |
