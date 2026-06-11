# Reddit Research: Observing / Monitoring Claude Code + Coding Agents

Agent: Reddit sweep (1 of 7) | Date: 2026-06-10
Method: WebSearch + redlib mirror (redlib.perennialte.ch) because reddit.com, old.reddit.com, api.reddit.com, pullpush.io and jina-proxied reddit all 403'd both WebFetch and single-file's headless browser. Full post + comment text pulled via curl for 40 threads across r/ClaudeAI, r/ClaudeCode, r/Anthropic, r/AI_Agents, r/mcp, r/ChatGPTCoding, r/claude, r/openclaw, r/PiCodingAgent, r/LocalLLaMA.

---

## Sources

High-signal threads (canonical URLs; scores as shown on mirror):

| # | Thread | Sub | Date | Pts |
|---|--------|-----|------|-----|
| 1 | [codeburn: TUI to see where CC tokens actually go](https://old.reddit.com/r/ClaudeAI/comments/1skqub5/) | ClaudeAI | 2026-04-13 | 882 |
| 2 | [Recon: CC agents as Tamagotchis in tmux](https://old.reddit.com/r/ClaudeAI/comments/1ru9yda/) | ClaudeAI | 2026-03-15 | 716 |
| 3 | [ccusage v15: live monitoring dashboard](https://old.reddit.com/r/ClaudeAI/comments/1lh71x0/) | ClaudeAI | 2025-06-21 | 484 |
| 4 | [Menu bar monitor + open-source trust blowup](https://old.reddit.com/r/ClaudeAI/comments/1nnri34/) | ClaudeAI | 2025-09-22 | 292 |
| 5 | [claude-code-templates --analytics dashboard](https://old.reddit.com/r/ClaudeAI/comments/1lxacw4/) | ClaudeAI | 2025-07-11 | 229 |
| 6 | [claude-spend: token dashboard, "results humbling"](https://old.reddit.com/r/ClaudeAI/comments/1r7ydj6/) | ClaudeAI | 2026-02-18 | 200 |
| 7 | [Tallr: dashboard for multitasking CC sessions](https://old.reddit.com/r/ClaudeAI/comments/1mv7x1y/) | ClaudeAI | 2025-08-20 | 156 |
| 8 | [My powerful Pi agent setup (extensions)](https://old.reddit.com/r/PiCodingAgent/comments/1t41thp/) | PiCodingAgent | 2026-05-05 | 151 |
| 9 | [abtop: monitor CC/Codex sessions like htop](https://old.reddit.com/r/claude/comments/1s7rbx3/) | claude | 2026-03-30 | 148 |
| 10 | [pi-emote: avatar for your pi agent](https://old.reddit.com/r/PiCodingAgent/comments/1t5awyh/) | PiCodingAgent | 2026-05-06 | 135 |
| 11 | [Catalogue of 100+ CC tools w/ links](https://old.reddit.com/r/ClaudeAI/comments/1ofltdr/) | ClaudeAI | 2025-10-25 | ~100 |
| 12 | [Added observability to CC (Helicone proxy)](https://old.reddit.com/r/Anthropic/comments/1mokox4/) | Anthropic | 2025-08-12 | 71 |
| 13 | [JARVIS Iron-Man command center in Obsidian](https://old.reddit.com/r/ClaudeAI/comments/1rnqiny/) | ClaudeAI | 2026-03-08 | 59 |
| 14 | [Keywords AI: how CC hooks observability actually works](https://old.reddit.com/r/Anthropic/comments/1qd1rto/) | Anthropic | 2026-01-14 | 49 |
| 15 | [OpenPi: desktop workbench for Pi coding agent](https://old.reddit.com/r/PiCodingAgent/comments/1tcrb2v/) | PiCodingAgent | 2026-05-14 | 47 |
| 16 | [Best extensions for PI? (new user)](https://old.reddit.com/r/PiCodingAgent/comments/1t0av3l/) | PiCodingAgent | 2026-04-30 | 38 |
| 17 | ["A car without a dashboard" complaint](https://old.reddit.com/r/ClaudeAI/comments/1pb04ce/) | ClaudeAI | 2025-12-01 | 35 |
| 18 | [You do NOT need to build a Mission Control](https://old.reddit.com/r/openclaw/comments/1rpm8tj/) | openclaw | 2026-03-10 | 18 |
| 19 | [SigNoz: instrumented CC with OpenTelemetry](https://old.reddit.com/r/Anthropic/comments/1nnxv4a/) | Anthropic | 2025-09-22 | 17 |
| 20 | [Mission control for Claude subagents (voicetree)](https://old.reddit.com/r/ClaudeAI/comments/1pqg9yo/) | ClaudeAI | 2025-12-19 | 16 |
| 21 | [ClaudeOrb: real-time usage monitor + desk gauge](https://old.reddit.com/r/ClaudeAI/comments/1rw3k5d/) | ClaudeAI | 2026-03-17 | 11 |
| 22 | [Anthropic API usage monitoring (OTel)](https://old.reddit.com/r/ClaudeAI/comments/1qv1w51/) | ClaudeAI | 2026-02-03 | 7 |
| 23 | [Tier list for agent observability tools?](https://old.reddit.com/r/AI_Agents/comments/1rfrvcw/) | AI_Agents | 2026-02-27 | 5 |
| 24 | [Visual "Mission Control" blueprint (prompts incl.)](https://old.reddit.com/r/openclaw/comments/1rk2ngk/) | openclaw | 2026-03-03 | 5 |
| 25 | [Stopped using claude squad, just worktrees](https://old.reddit.com/r/ClaudeAI/comments/1lsgaab/) | ClaudeAI | 2025-07-05 | 5 |
| 26 | [Observability when subagents nest 3-4 levels](https://old.reddit.com/r/AI_Agents/comments/1rs8uz7/) | AI_Agents | 2026-03-13 | 3 |
| 27 | [cc-lens: local dashboard for sessions/tokens/costs](https://old.reddit.com/r/Anthropic/comments/1sabaop/) | Anthropic | 2026-04-02 | 3 |
| 28 | [Notch Pilot: MacBook notch live CC dashboard](https://old.reddit.com/r/Anthropic/comments/1smzrq5/) | Anthropic | 2026-04-16 | 2 |
| 29 | [Central cockpit for agents across servers?](https://old.reddit.com/r/AI_Agents/comments/1tvhdgf/) | AI_Agents | 2026-06-03 | n/a |
| 30 | [Conductor Mac app (parallel CCs)](https://old.reddit.com/r/ClaudeAI/comments/1m8fq16/) | ClaudeAI | 2025-07-24 | 19 |

Also digested (lower signal): 1qqolhi (CWHAP TUI), 1qisywq (Formic Docker mission control), 1tt0m1p + 1s3z3qi (dashboard posts w/ zero traction), 1r4n24y (VS Code agent-team monitoring question), 1lf9q07 (Crystal worktree UI), 1lfcg4q (Claudia launch), 1m5xwsg (Vibe Kanban), 1levs3i (ccusage 1k-stars story), 1stjwg5 (PI + local Qwen), 1mom867-skipped.

Dead ends: reddit.com / old.reddit.com / api.reddit.com 403 for WebFetch, curl and single-file headless; pullpush.io timed out; jina reader proxied but got 403 from reddit; redlib.catsarch + rl.bloat.cat blocked. Only redlib.perennialte.ch worked (curl only — it Cloudflare-challenges headless browsers, so single-file saves fell back to .md extracts per mission rules).

---

## Findings (per-thread digests)

### 1. codeburn — "TUI to see where Claude Code tokens actually go" (882 pts, Apr 2026)
- OP spent $200+/day with zero visibility. ccusage gives per-model/day cost, but he wanted *what kind of work* burns money. Classifies every turn into 13 deterministic categories (coding, debugging, exploration, brainstorming, conversation...) from tool-usage patterns — no LLM calls.
- Killer stat: 56% of spend was "conversation" turns (no tool use); actual coding (edits/writes) only 21%. The mod TL;DR: "we're all acting as emotional support devs for Claude."
- Real anomaly catch: a user discovered CC silently spawning thousands of terminal sessions running a swarm command "every few minutes just eating up my tokens" — monitoring caught a runaway background automation.
- Feature requests: hit-rate / retry-rate per task ("does it one-shot or take seven tries"), honor CLAUDE_CONFIG_DIR (not hardcoded ~/.claude), break out cached tokens (top criticism), Claude Desktop coverage, MCP-server cost breakdown (poorly designed MCP servers dump full tool lists into context every turn = hidden cost).
- Accuracy caveat: data from ~/.claude transcripts is wrong if user deletes/clears conversations.
- Repo: github.com/AgentSeal/codeburn (`npx codeburn`). UI: cost by task type/project/model/tool/MCP server, gradient-bar daily chart, arrow-key day/week/month, SwiftBar menu widget.

### 2. Recon — "Claude Code agents as Tamagotchis" (716 pts, Mar 2026)
- Rust+Ratatui tmux-native dashboard for parallel agents. Mod TL;DR: solves "the chaos of multiple running agents"; tmux-native praised as "more responsive and practical than clunky web dashboards."
- #1 feature request by far: per-agent context-window usage at a glance ("which agents are about to run out of context or are burning tokens inefficiently"). OP's context bar "turns red when close to full."
- Gold quote (Ok_Diver9921): "Dashboards with 50 charts are useless when you are running 4 agents overnight — you just need to glance at a terminal and know if something needs attention."
- Tamagotchi metric mapping suggested: hunger = context fill, health = error rate over last N tool calls, mood = recent completion success/failure.
- Stop-hook pattern (mrtrly): on every session end log a structured JSONL summary + a short haiku-generated "what just happened" note + append to a patterns file → persistent memory of agent behavior across weeks. "Real-time visibility + persistent behavior memory: the combination is more useful than either alone."
- Multi-agent failure mode: agents "fixing" each other's edits in infinite loops; cures: per-agent git clones/worktrees, file locks, "wait 30s if build errors appear in files you didn't edit."
- Status distribution idea: pipe agent status over a Unix socket so any tmux pane (even over SSH/phone) can render it.
- Related tools surfaced: PixelHQ, fazm (github.com/m13v/fazm), InsAIts (github.com/Nomadu27/InsAIts — security layer on agent-to-agent comms: prompt injection, credential exposure, semantic drift), AgentEKG ("realtime dashboard that grows/shrinks dynamically with the number of agents and sub agents... hooks and event triggers").
- Repo: github.com/gavraz/recon.

### 3. ccusage v15 live dashboard (484 pts, Jun 2025) + 1k-stars thread
- The canonical usage tool (github.com/ryoppippi/ccusage). v15 added `blocks --live`: burn rate, smart projections for session/billing block, token-limit warnings, "like htop but for your Claude Code tokens."
- Comment demands: exact 5-hour-window semantics (resets round to the full hour — tools must replicate Anthropic's window math or users distrust numbers), Pro/Max plan support, multi-instance accuracy (answer: all in local JSONL), Claude Desktop usage not captured, cross-device sync (recurring ask, also in 1lsnsci and 1levs3i).
- Accuracy skepticism is a genre: separate thread "I wonder if ccusage is really accurate?" — live count showed 15% when the user hit their real limit.
- ccusage later integrated with CC's statusline feature (1mlweli). Pricing data source suggestion: models.dev.

### 4. Menu bar monitor + trust blowup (292 pts, Sep 2025)
- Simple value prop: "start a complex prompt → switch task → paranoidly check every 30s." A glanceable running/done/idle status + completion notification fixed it.
- The thread became a referendum on telemetry trust: app claimed "free and open source" but the GitHub repo had only a README. Users: "for a privacy-focused tool that monitors all my development processes, an unverifiable binary raises questions"; "Apple notarization is not a security guarantee" (with malware citations); several refused to install; one user just built their own copy with Claude in an afternoon.
- Feature asks: handle 12 simultaneous instances, detect "waiting for approval" state, Windows/Linux ports, 5h-window context display, icons not text (menu bar real estate).

### 5. claude-code-templates --analytics (229 pts, Jul 2025)
- `npx claude-code-templates@latest --analytics` → localhost:3333 dashboard: real-time session list, token charts, project breakdown, CSV/JSON export. "Runs completely local — no data leaves your machine" stated up front (this phrase appears in nearly every successful tool post).
- Praised: "terminal-style dark theme looks really sharp." Requested: cached-token tracking, 5-hour-window start detection, session-duration tracking, token-spike alerting, activity heatmaps/timeline, cross-machine sync, end-of-session "session learning" summary, light theme (accessibility).

### 6. claude-spend (200 pts, Feb 2026)
- Built by a non-coding PM. Questions it answers: tokens per conversation/day/model; most expensive prompts ranked; cache re-read vs new output ("~99% re-reading"); weekday burn patterns. Plus templated "actionable insights."
- Community pushback: raw token volume misleads because cache reads are heavily discounted (free on subscription) — cost math must price cache classes separately or users call it wrong.
- Workflow consensus in comments: /clear aggressively, keep CONTEXT.md/PLAN.md, orchestrator + fresh subagents to prevent context bloat.

### 7. Tallr (156 pts, Aug 2025)
- Pain: agent sits 20 min waiting for a "yes" while user is on another project; user refuses auto-accept ("I like checking each step").
- UI: session cards per project with state (idle / pending / working), click-to-jump to the owning CLI/terminal, floats always-on-top "like a little music player," tray icon + notifications. Works with Claude, Gemini CLI, Codex.
- Relentless "open source it please" pressure until repo shipped (github.com/kaihochak/tallr). Windows asked for repeatedly.

### 8. abtop (148 pts, Mar 2026)
- htop-for-agents: token usage, context-window utilization, rate limits, child processes, open ports, per session; CC + Codex; macOS/Linux (Windows asked).
- Trust nuance: user worried "that dashboard is increasing your token usage" — OP: everything from local files (transcripts, ps, lsof), zero API calls; the optional AI session summary is `claude --print`, cached. Detect sessions by process command-string matching — broke on nonstandard binary paths (fixed live in-thread).
- Repo: github.com/graykode/abtop. Requests: Codex desktop app, opencode support.

### 9. CC observability mechanics (Keywords AI 49 pts; Helicone 71 pts; SigNoz 17 pts; SigNoz API 7 pts)
- Three viable pipelines discussed across threads:
  1. JSONL transcripts: CC writes everything (thinking blocks, tool calls, exact token splits incl. cache creation/read) to ~/.claude/projects/{project}/{session}.jsonl; Stop hook fires post-turn → parse transcript → rebuild hierarchical trace tree (session → thinking/tool spans w/ durations). "CC is a post-hoc system; no real-time event stream out of the box."
  2. ANTHROPIC_BASE_URL proxy (Helicone/LiteLLM+Langfuse): captures system prompts, tool calls, per-request cost; community sniffed at the vendor-ad angle ("Yep, that's an ad").
  3. Official OTel (docs monitoring-usage): tokens in/out over time, sessions/conversation depth, cost USD, P95 command duration, success rate, terminal type, per-user requests, model distribution, tool-type usage (Read/Edit/Bash/TodoWrite...), rolling 5h quota consumption.
- Alternative local logger: github.com/dreampulse/claude-code-logger.
- Recurring question users want answered: "when the agent takes 40s or loops on a shell command, where exactly is the bottleneck?"

### 10. JARVIS Obsidian command center (59 pts, Mar 2026)
- 13-widget "Iron Man" dashboard, then rebuilt as Tauri macOS app + SwiftUI iOS + Obsidian, all fed by a Node.js WebSocket companion server bridging to Mac-local processes. Polls CC sessions every 3s.
- Widgets: live session monitor w/ subagent detection; 30-day token/cost diagnostics; agent cards with robot avatars + "memory freshness"; voice command (whisper-cpp) with streaming token-by-token terminal; session resume bar (session id + Resume/New); TTS.
- Architecture note: widgets share one ctx object via a central orchestrator; CSS Grid + ResizeObserver, no drag-drop lib.

### 11. Mission-control debate (r/openclaw pair + voicetree + Formic)
- Pro: "I've got 5 projects with regular pivots — the dashboard helps me stay on track and is an easy way to tell when we've drifted from our plans" (plan-drift detection); task assignment needs a surface; avatar views are loved (pokemon avatars, "digital office" where each agent sits at a desk; "seeing pokemon work together is COOL").
- Anti (18 pts thread): "a glorified UI... you'd be better off without it"; builder confessions of stripping dashboards down and living in Discord/Telegram + voice. Synthesis comment: "start without one, add only when pain appears"; "mission control is essentially a cleaned-up version of the notes the agent already takes."
- Blueprint thread modules people prompt for: tasks board, content pipeline, memory interface w/ search, calendar/cron overseer, digital office visualizer, team structure screen.
- voicetree (mission control for subagents): visual dependency-graph of subtasks, launch Claude per subtask "transparently (which is what you miss when Claude uses standard subagents — no way to see or control what it's doing)". Best UX critique in sweep (insignificant_bits): "don't lean so hard into the diagram as the UI — it's a view into the DAG execution; consoles should pop at a fixed location, e.g. a full-height console panel that splits the view."
- Formic (0 pts but architecturally closest to our build): Docker container mounts repo + auth keys, spawns claude-code processes, streams terminal logs to dashboard, JSON-file DB (git-friendly). Note: dashboard posts are a crowded genre — most get 0-5 pts; differentiation matters.

### 12. Multi-agent orchestration UIs (Conductor / Claudia / Crystal / Vibe Kanban / claude squad)
- Conductor (conductor.build): parallel CCs via auto worktrees; top comment: "It really is amazing but how do we trust it, the code is closed?" Sub r/conductorbuild later reports token usage higher in Conductor than direct, and complaints it runs CC via `claude -p` rather than a real terminal session.
- claude squad: "pretty buggy... lag, couldn't scroll the old convo log" → user went back to raw worktrees + own terminals. Reliability beats features.
- Catalogue thread (1ofltdr) tool census — usage tracking: ccusage, ccflare (github.com/snipeship/ccflare — "web UI dashboard with really nice metrics visualization"), Claude-Code-Usage-Monitor (github.com/Maciek-roboblog), viberank (leaderboard). Session tooling: claude-code-tools (tmux), cc-sessions, cchistory (all bash commands Claude ran), cclogviewer (JSONL→HTML), ccexp. Orchestrators: claude-squad, claude-swarm, happy-coder (push notifications when agents need input), TSK (Docker-sandboxed, returns git branches), crystal (github.com/stravu/crystal). Statuslines: claude-powerline, ccstatusline, claudia-statusline (Rust+SQLite), claude-code-statusline (4-line w/ cost). Hooks: TDD Guard, cc-notify, cchooks (py), claude-code-hooks-sdk (php). Reference: github.com/hesreallyhim/awesome-claude-code (13.2k stars).

### 13. Enterprise/production agent observability (r/AI_Agents)
- Tier-list thread: "most observability tools are really just fancy logging... they tell you what happened, not why the agent decided that at step 3." Fix: log the full context object at every agent handoff; "when an agent fails the question is what information did it have when it decided."
- Multi-agent tracing: discrete run per agent invocation + call-chain header propagated through the tree → one lineage; run-history diffing to catch regressions; schema validation for deterministic failure catching.
- Nested subagents (3-4 deep): cost attribution requires parent_call_id propagation enforced at proxy level; "flat traces + correlation IDs solve 80% of debugging"; graph DBs only for cross-session patterns. Silent sub-agent degradation across hundreds of sessions is the unsolved scary case.
- Stack names dropped: Langfuse, Arize Phoenix, LangSmith, OTel→Postgres/ClickHouse, dunetrace, AgentOps MCP, Shepherd MCP.

### 14. PI / pi-coding-agent ecosystem (r/PiCodingAgent exists and is active)
- OpenPi (47 pts, May 2026): Electron desktop workbench wrapping @earendil-works/pi-coding-agent — session sidebar, conversation view, command palette, source-control panel, diff viewer, terminal. Validates demand for a UI layer over PI. Electron-vs-Tauri war in comments; key voice: "just use web server and store as PWA, it's a better way since it's using existing browser" — direct support for a web/Docker dashboard. Pain echoed: "for every in-progress session I need to leave a terminal window open — gets messy"; want retroactive visibility of all sessions; want to re-home sessions that "start in X but turn out to be relevant for Y."
- pi-emote (135 pts): JRPG avatar that emotes with agent state; per-model avatars wanted; kitty image protocol breaks under tmux/zellij. Fun/personality sells in this community.
- Power setup (151 pts): pi-fork (spawn forks of main agent — "6 parallel forks to gather context"), pi-observational-memory (Mastra-style compaction; sessions last weeks), pi-minimal-subagent (advisor + reviewer roles), pi-codemapper, pi-rtk-optimizer → a PI dashboard must render forks/subagents and compaction events, not just one session.
- Extensions thread (38 pts): permission-gate vs pi-less-yolo (github.com/cjermain/pi-less-yolo) — "constant permission asking is security theater; lock it in a container, let it go YOLO, control permissions on the git server" → containerized autonomy + observation is the emerging norm. Users want PI but "in OpenCode's TUI" (prettiness gap); someone vibe-coded a side panel from pi-powerline-footer.

### 15. Limit anxiety & ambient displays
- "A car without a dashboard" (35 pts): lost 1000+ pages at context limit w/ no warning; demands fuel-gauge UX — context meter, warnings at 80/90/95%, export before death.
- ClaudeOrb: session % + weekly limits + countdown timers + 7-day spend trend; building a physical USB desk display that "glows amber near limit, red when nearly out."
- Notch Pilot: lives in MacBook notch; live 5h session % + weekly limits; permission prompts rendered inline (shell command code block, red/green diff for file edits, URL parsing) with Deny/Allow/Always-allow writing to settings.json; per-session project/model/uptime/permission-mode; click → jump to hosting terminal; reactive buddy face; 24h heatmap; "no analytics, no telemetry."
- Others in genre: physical analog gauges (r/diyelectronics), Raspberry Pi quota display (github.com/fuziontech/claude-quota-display), macOS widgets, statusline burn-rate.
- Central cockpit demand (Jun 2026, r/AI_Agents): open-source, multi-server, real-time session view, dispatch tasks, shared workspace — "like a server-side Codex Mobile"; candidates named: OpenAgents Workspace, AgentOS, Omnara (YC S25, control agents from phone).

---

## Design takeaways (concrete)

1. Glanceability beats chart count. The most-upvoted sentiment in the sweep: "dashboards with 50 charts are useless... you just need to glance and know if something needs attention." Lead with a fleet view of agent cards: state (working / waiting-for-approval / idle / done / error), context-fill bar that goes amber→red, current task one-liner, click-through to detail.
2. The waiting-for-input state is the #1 actionable signal. People lose 20+ minutes because an agent silently waits on a permission prompt. Detect and surface "needs you" prominently + notifications. Render the pending permission inline (Notch Pilot pattern: command code block / red-green diff / Deny-Allow-Always).
3. Context-window fill per agent is the most requested metric, ahead of cost. Treat context as fuel: meter, thresholds at 80/90/95%, prediction to exhaustion/compaction.
4. Token/cost views must price cache classes correctly (input vs cache-create vs cache-read vs output) or power users will dismiss the tool as inaccurate. Replicate Anthropic's 5h-window semantics exactly (rounds to full hour). Expect and design for accuracy skepticism — show raw numbers and provenance.
5. Classify spend by activity, not just totals. codeburn's 13 deterministic categories (debugging vs coding vs "conversation") produced the sweep's most viral insight (56% chit-chat). Add per-MCP-server cost (tool-list context bloat) and retry/hit-rate per task ("one-shot or seven tries").
6. Event source of truth on CC: ~/.claude JSONL transcripts + hooks (Stop/PreToolUse/etc.) for real-time-ish events; OTel for fleet metrics. "Enable every hook possible — Claude Code supports it." Build hierarchical traces: session → turn → thinking/tool spans with durations; for subagents propagate parent ids (flat trace + correlation id covers 80% of debugging).
7. Subagent opacity is a felt pain: "standard subagents — no way to see or control what they're doing." A subagent/fork tree (PI forks too) with live status is a differentiator; nobody has a good answer for CC Agent Teams in VS Code either.
8. Local-first, no-telemetry is table stakes and must be stated loudly. Every successful tool post says "no data leaves your machine." The 292-pt menu-bar thread shows closed-source monitoring tools get roasted; people verify with network sniffers (LuLu) and refuse unverifiable binaries. Our dashboard must be open/inspectable, work fully offline, and document exactly what it reads.
9. The dashboard must not burn tokens. Read local files; any LLM-generated summaries (haiku "what just happened" notes) must be optional + cached. Conductor gets flak for inflating token usage.
10. Cross-agent file-conflict awareness: show which files each agent touched recently; warn on overlap (the "agents fixing each other's fixes" loop). Worktree/branch awareness per agent.
11. History should be a flight recorder: full session replay turn-by-turn (cc-lens), all bash commands run (cchistory), Stop-hook JSONL log + per-session digest accumulating into a patterns file. GitHub-style activity heatmap is a loved view.
12. Fun is adoption fuel: tamagotchi/avatar/pokemon/digital-office metaphors repeatedly outperform sober tools on engagement (716 + 135 pts). A premium dark "mission control" can carry a personality layer (per-agent avatar with mood = recent success, hunger = context fill) without sacrificing seriousness.
13. Mind the anti-dashboard camp: "start without one, add only when pain appears" / "the UI abstraction is a waste of time." Ship value at first glance with zero config (npx-style one command, auto-discovers ~/.claude and PI sessions), or users revert to tmux + Discord.
14. Web-served PWA in Docker is a defensible delivery choice: PI users explicitly prefer "web server + PWA using the existing browser" over Electron/Tauri (Linux webkit2gtk pain), and the container-plus-YOLO pattern ("permission prompts are security theater; lock blast radius in a container and observe") matches our Docker hosting.
15. Click-through to the live terminal is expected: every fleet tool (Tallr, Notch Pilot, recon) lets you jump from card → owning terminal/session. Also surface "jump back" deep links and a fixed full-height console panel rather than floating popups (voicetree critique).
16. Recurring unmet asks = roadmap candidates: multi-machine/multi-server aggregation (one cockpit over SSH-reachable hosts; asked 5+ times, "no monitoring software supports this"), waiting-approval detection, Windows support (constantly requested, most tools are macOS-first), Codex/Gemini/opencode coverage beyond CC, mobile remote view (Omnara/happy-coder niche).

---

## Assets saved

All in `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__references\articles\` (single-file failed on reddit.com AND on the redlib mirror — Cloudflare challenges headless Chromium — so per mission fallback these are markdown extracts of post + top comments):

- `reddit-codeburn-token-tui.md` — 882-pt codeburn thread
- `reddit-recon-tamagotchi-agents.md` — 716-pt recon/tamagotchi thread
- `reddit-ccusage-v15-live-dashboard.md` — 484-pt ccusage v15 thread
- `reddit-menubar-monitor-trust-debate.md` — 292-pt menu-bar + trust thread
- `reddit-claude-spend-token-dashboard.md` — 200-pt claude-spend thread
- `reddit-openpi-desktop-workbench.md` — 47-pt OpenPi (PI workbench) thread

Raw HTML + parsed text of all 40 threads in `/tmp/threads/` (ephemeral).
