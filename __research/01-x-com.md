# X.com Research: Agent Observability, Claude Code Dashboards, Mission-Control UIs

Research agent 1 of 7 — priority source X.com (Twitter). Date: 2026-06-10.
Method: 20+ web searches scoped to x.com; verbatim text recovered via `publish.x.com/oembed` (curl; WebFetch gets 402'd) and single-file page saves. Nitter mirrors (lightbrd.com) are Cloudflare-walled; threadreaderapp is login-walled — both dead ends. Raw verbatim archive of ~55 posts: `__research/tweets_extracted.md`.

---

## Sources

### Official Anthropic / Claude Code team
- https://x.com/ClaudeCodeLog/status/2053913638197416198 — CC 2.1.139 changelog: Agent View (Research Preview), `claude agents`, /goal
- https://x.com/trq212/status/2053979505346425179 — Thariq (Anthropic): Agent View = "tmux built for CC"
- https://x.com/dickson_tsai/status/2029235808235078095 — Dickson Tsai (Anthropic): HTTP hooks — build a localhost web app to view CC progress + manage permissions
- https://x.com/dickson_tsai/status/2019314348632555651 — /debug built-in skill reads session debug logs
- https://x.com/claudeai/status/1972732965219438674 — official /usage real-time usage tracking
- https://x.com/claudeai/status/2044131493966909862 — desktop redesign: multiple sessions side-by-side + sidebar
- https://x.com/claudeai/status/2026418433911603668 — Remote Control: phone takeover of local sessions
- https://x.com/_catwu/status/2026421789476401182 — /remote-control rollout to Max users
- https://x.com/_catwu/status/1922352912996372578 — OpenTelemetry support announcement (metrics stay in your infra)
- https://x.com/bcherny/status/2019472394696683904 — Boris Cherny: Teams / Agent Swarms launch
- https://x.com/bcherny/status/2025007398537380028 — subagents support worktree isolation
- https://x.com/claudeai/status/2060042710753382816 — dynamic workflows: hundreds of parallel subagents
- https://x.com/sidbidasaria/status/1993407765558251657 — Plan Mode spawns parallel subagents
- https://x.com/claudeai/status/2042273755485888810 — Cowork enterprise: usage analytics + expanded OTel
- https://x.com/ClaudeCodeLog/status/2017339402846892217 — tool call failures/denials added to debug logs

### Community observability/dashboard tools (builders announcing)
- https://x.com/dani_avila7/status/1943477451696283975 — Claude Code Analytics Dashboard (`npx claude-code-templates@latest --analytics`, localhost:3333)
- https://x.com/dani_avila7/status/1947805929883209856 — web UI for CC conversations (`--chats`)
- https://x.com/dani_avila7/status/2016948810832814445 — complaint: CC telemetry/traces lacking; Cursor shipped first
- https://x.com/dani_avila7/status/1992271570891387051 — hooks reference guide (which hook when)
- https://x.com/chipro/status/1945527700808184115 — Chip Huyen open-sources Sniffly (log analytics, error taxonomy)
- https://x.com/PawelHuryn/status/2041626268941115548 — built phuryn/claude-usage from JSONL→SQLite→Chart.js
- https://x.com/jarrodwatts/status/2007579355762045121 — Claude HUD plugin (context, tools, subagents, todos)
- https://x.com/ErickSky/status/2035164017161855097 — Claude HUD green→red context bar evangelism
- https://x.com/iannuttall/status/1954272037976842547 — ccusage statusline config
- https://x.com/iannuttall/status/1939292530321023101 — macOS toolbar GUI for ccusage (warnings 70%/90%, burn rate)
- https://x.com/cc_usage/status/1968824444320718865 — ccusage v17: tracks Claude Code AND Codex
- https://x.com/nyatinte/status/1935642164626891104 — ccusage Raycast extension
- https://x.com/Iamshankhadeep/status/1938648620951339305 — CCSeva macOS menu bar token monitor
- https://x.com/eleven21/status/1957865869998190785 — ccstatusline (model, branch, tokens, duration, block timer)
- https://x.com/BHolmesDev/status/2015992537249452209 — statusline showing context % delta per exchange
- https://x.com/shefi89/status/2023426929664430396 — Zellaude: Zellij status bar of live CC sessions
- https://x.com/dat_attacked/status/1958919816976507204 — RT of @DylanCouzon Dev-Agent-Lens (OSS tracing for CC)
- https://x.com/legalscape/status/2038904140630536399 — OTel → Prometheus/Loki/Grafana writeup
- https://x.com/moneymog/status/2046528031578079410 — ZOZO: MDM + OTel + BigQuery for hundreds of employees
- https://x.com/imjaredz/status/2019508938363007242 — "/insights … All roads lead back to agent observability"

### Mission-control / multi-agent managers
- https://x.com/koltregaskes/status/2018029594524496165 — Bhanu's Mission Control: React + Convex, 10 agents
- https://x.com/JulianGoldieSEO/status/2027320446807629953 — OpenClaw Mission Control launch feature list
- https://x.com/JulianGoldieSEO/status/2028774300598313013 — "99% of people… zero idea what their agents are doing"
- https://x.com/Jacobsklug/status/2028829013305958685 — 3 maturity levels of mission controls
- https://x.com/GanimCorey/status/2020987705648132570 — built own Mission Control; realtime status + WebSocket fixes
- https://x.com/nyk_builderz/status/2040002586175025575 — Mission Control auto-detects CC/Codex/Hermes/OpenClaw runtimes
- https://x.com/courtstarr/status/2017630394380693600 — "I can see this becoming a core feature & UI for Claude Code"
- https://x.com/waynesutton/status/2017837315801158009 — "Mission Control powered by @convex"
- https://x.com/GithubProjects/status/2033555175005421880 — "Mission control for Claude Code… one floating panel"
- https://x.com/k1rallik/status/2053946261246459950 — "It stopped being a coding assistant. It became a command center."
- https://x.com/Saboo_Shubham_/status/1944222006599463011 + https://x.com/addyosmani/status/2013333095244800481 + https://x.com/Arindam_1729/status/2008879813302596000 — Vibe Kanban
- https://x.com/moofeez/status/1907893901077196861 + https://x.com/obie/status/1937526165742190628 — Claude Squad
- https://x.com/mufeedvh/status/1935703290471149759 + https://x.com/getAsterisk/status/1964262082565611873 — Claudia → Opcode (15k stars)
- https://x.com/yuruclip/status/2016713280098533790 — yume GUI ("advanced analytics")
- https://x.com/majidmanzarpour/status/1950626486244749750 + https://x.com/melvynxdev/status/1948261148954083613 — Conductor (worktree parallel agents)
- https://x.com/steipete/status/1956340397900177686 — Steinberger's anti-wrapper critique
- https://x.com/nateliason/status/1942990164059361524 — VibeTunnel + Tailscale as session dashboard
- https://x.com/harjtaggar/status/1957821931505480168 + https://x.com/TimSuzman/status/2008337584175673480 + https://x.com/ajeetsraina/status/1956063952162427257 — Omnara command center
- https://x.com/iannuttall/status/1963938928186245536 — Happy Coder (type `happy` instead of `claude`)
- https://x.com/jasonzhou1993/status/1938195729824330201 — 10 parallel design variants via subagents + worktrees

### PI coding agent (@badlogicgames ecosystem)
- https://x.com/dejavucoder/status/2018617028995879256 — PI philosophy: 4 default tools, sessions are trees
- https://x.com/mitsuhiko/status/1998043028368544010 — Armin Ronacher praises PI input handling
- https://x.com/BBleimschein/status/2034959936346521860 — Telegram remote: /handover, /sessions, /model
- https://x.com/nicopreme/status/2024129561106018530 — pi-web-access Ctrl+S mid-flight search interception
- https://x.com/bentlegen/status/2030290531062788343 — /glance image sharing streams back via SSE
- https://x.com/dxhuang/status/2057468157087162798 — pie (Rust port): multi-agent comms, orchestration, state mgmt
- https://x.com/omarsar0/status/2050009901234282649 — DeepSeek-V4-Pro on PI building an LLM wiki

### Hooks education (the data source for our event stream)
- https://x.com/akshay_pachaar/status/2037523396876173783 — "CLAUDE.md is a suggestion. Hooks are a guarantee."
- https://x.com/PrajwalTomar_/status/2041403355332005890 — hooks are deterministic lifecycle shell commands
- https://x.com/Blum_OG/status/2040872554609750325 — 8 practical hooks list (incl. "log all commands")
- https://github.com/disler/claude-code-hooks-multi-agent-observability — IndyDevDan's canonical repo (video: "I Can SEE EVERYTHING: Claude Code Hooks for Multi Agent Observability")
- https://github.com/anthropics/claude-code/issues/16424 — feature request: expose agent context in hook payloads for multi-agent observability

---

## Findings

### 1. Anthropic itself converged on "mission control" — Agent View (May 2026)
The single most important signal. CC 2.1.139 shipped **Agent View**: "a single list of every Claude Code session — running, blocked on you, or done. Run `claude agents` to get started" (@ClaudeCodeLog, May 11 2026). Thariq (@trq212, Anthropic): *"Agent view is the best Claude Code native way to manage multiple sessions, kind of like tmux built for CC. We spent a lot of time getting the details right."* Community reaction (@k1rallik): *"It stopped being a coding assistant. It became a command center. Anthropic shipped Agent View. One screen.. Every AI session running.. No context switching.. `claude agents` opens a live board with every session grouped by…"* @intheworldofai: *"manage multiple background Claude sessions from one interface, peek into agents, reply inline, and launch autonomous tasks with `claude --bg`."* Implication: our dashboard should treat **session state triage (running / blocked-on-you / done)** as the primary axis, not a nice-to-have. Agent View is terminal-bound and single-machine — a web/Docker mission control that aggregates CC + PI is the obvious gap.

### 2. HTTP hooks are the officially blessed feed for exactly our use case
Dickson Tsai (@dickson_tsai, Anthropic, Mar 2026): *"In Claude Code, we've recently launched HTTP hooks, easier to use and more secure than existing command hooks! You can build a web app (even on localhost) to view CC's progress, manage its permissions, and more. Then, now that you have a server with your hooks processing logic…"* — This is a first-party invitation to build precisely our product: hooks POST lifecycle events to our Docker server; no shell-script relays needed. Complementary: /debug (reads session debug logs), debug logs now include tool-call failures and denials (2.1.27), and /insights (@imjaredz: *"All roads lead back to agent observability"*). The open GitHub issue #16424 asks to "Expose Agent Context in Hook Event Payloads for Multi-Agent Observability" — i.e., today, attributing hook events to a specific subagent is the known pain point; our schema should carry session_id + agent/subagent identity from day one (disler's repo solves it with source-app + session tagging on every event).

### 3. The pattern everyone copies: disler's hooks → bus → live dashboard
IndyDevDan's `claude-code-hooks-multi-agent-observability` (video: "I Can SEE EVERYTHING") is the canonical OSS reference: a `send_event.py` hook script forwarding all 12 hook event types (PreToolUse, PostToolUse, Stop, SubagentStop, Notification, SessionStart…) to a Bun/SQLite server, with a Vue dashboard of live event rows color-coded per session/app. Derivative repos (simple10/agents-observe) advertise: *"Watch tool calls stream in as they happen (PreToolUse → PostToolUse with results)"* and *"See the full agent hierarchy — which subagent was spawned by which parent."* That hierarchy view is repeatedly named as the differentiator.

### 4. Cost/token anxiety is the #1 emotional driver — a whole tool genus exists
- @PawelHuryn (Apr 2026): *"Claude subscriptions can be 10-30x cheaper than the API. But you have no idea why you keep hitting limits. I run Claude Code on a Max (x20) plan. Hundreds of sessions, thousands of turns. No breakdown by project, no model split, no cost visibility. Just a monthly bill. So I…"* — built phuryn/claude-usage: parses the JSONL CC already writes to `~/.claude/projects/`, stores in SQLite, serves Chart.js on localhost:8080. His 30-day stats: 440 sessions, 18,000 turns, $1,588 API-equivalent. Found an Anthropic caching bug (700M cached tokens in a day) just by looking at the chart.
- ccusage ecosystem: statusline integration (@iannuttall), v17 tracks Codex too (@cc_usage), Raycast (@nyatinte), CCSeva menu bar (@Iamshankhadeep), macOS toolbar GUI: *"Live usage tracking, Usage warnings at 70% and 90%, Plan detection (Pro/Max etc), Burn rate calculation, Cost tracking"* (@iannuttall).
- Official /usage shipped Sept 2025 (@claudeai) — but only a progress bar; the community keeps building breakdowns because the official one lacks per-project/per-model granularity.
- @meta_alchemist (Mar 2026): *"the problem with Claude Code leaking/wasting tokens is very apparent now, everyone been sharing screenshots."*
Takeaway: per-session AND per-project cost split, model split, burn rate, and 5-hour-block countdown are table stakes; "API-equivalent $ saved vs subscription" is a beloved vanity stat.

### 5. Error analytics is an underserved, loved feature
Chip Huyen (@chipro, Jul 2025) on Sniffly: *"I open sourced Sniffly, a tool that analyzes Claude Code logs to help me understand my usage patterns and errors. Key learnings: 1. The biggest type of errors Claude Code made is Content Not Found (20 - 30%). It tries to find files or functions that don't exist…"* An error-taxonomy panel (tool failures, denials, not-found, user interruptions) gives the dashboard analytical depth nobody else's pretty UI has. Dev-Agent-Lens (@DylanCouzon): *"See raw prompts, tool calls, token/cost spikes… add evals, set budgets, catch failures."* Sentry's framing (@sentry, Apr 2026): *"Effective agent monitoring needs two things: dashboards that show you what's happening across all your agents, and traces that show you exactly why something went wrong in a specific run. Most tools give you one or the other."*

### 6. Mission Control (OpenClaw/Bhanu) defined the 2026 aesthetic + feature canon
Bhanu Teja P (SiteGPT) built it with **React + Convex** (reactive DB = free real-time): 10 agents with MCU names (Jarvis lead, Shuri engineer, Fury PM), shared task board, threaded agent-to-agent discussions, claims/reviews/refutes. @JulianGoldieSEO: *"See all agents in one dashboard → Track tasks in Kanban boards → Watch agents talk to each other → Approve actions in real time → Run everything on autopilot."* @Jacobsklug's 3 maturity levels: L1 Basic = see all agents + spin up new ones; L2 = task orchestration; L3 = "full operating systems running your entire business." @nyk_builderz's version *"auto-detects and manages all your agent runtimes — Claude Code, Codex CLI, Hermes Agent, and OpenClaw… verifies auth status."* @courtstarr: *"I can see this becoming a core feature & UI for Claude Code or Cursor."* hosted: missioncontrolhq.ai — tagline literally *"Your AI agents are working. You just can't see them."* Our dashboard's "agent registry" should auto-detect runtimes (CC + PI binaries, auth state) — that detail got specific praise.

### 7. Wrapper skepticism — don't replace the terminal, observe it
Peter Steinberger (@steipete): *"Really love the worktree management; not a fan of wrapping claude. You lose features: I don't see inline diffs, no todo list, can't cancel, no plan mode. Can't beat the terminal!"* This is a recurring power-user stance (also @adsholoko: "I don't want to leave the IDE"). Strategic consequence: a passive observability plane (hooks/logs in, dashboard out) avoids the wrapper trap entirely — users keep their terminal; we give them the missing eyes. Omnara/Happy Coder/VibeTunnel succeed because they relay the real session rather than re-implement it.

### 8. PI coding agent: small but opinionated ecosystem, no dashboard exists yet
PI (@badlogicgames / @earendil-works): *"sessions are trees and it can store session state"* (@dejavucoder) — session trees are richer than CC's flat sessions and would visualize beautifully. Extensions show the integration surface: Telegram remote control with /handover and /sessions (@BBleimschein), pi-web-access with Ctrl+S mid-flight interception of agent searches (@nicopreme), /glance image sharing streaming back over SSE (@bentlegen). @dxhuang is porting PI to Rust ("pie") specifically for *"multi-agent communication, task orchestration/assignment, state management."* Nobody has shipped a PI observability dashboard — first-mover opportunity for our PI lane.

### 9. The HUD/statusline culture defines which live metrics people actually want
Claude HUD (@jarrodwatts, Jan 2026): *"context remaining in the session · what tools are executing · which subagents are running · claude's to-do list progress."* @ErickSky's viral Spanish version emphasizes *"Barra visual de contexto (verde → rojo, nunca más te quedas sin tokens de sorpresa)"*. ccstatusline (@eleven21): *"model name, git branch, token usage, session duration, block timer."* @BHolmesDev: context % plus **delta per exchange** ("these tool calls added 3% to my window"). These five numbers — context %, active tool, active subagents, todo progress, block timer — are the proven per-session vitals row.

### 10. Multi-agent orchestration UIs (the timeline view precedent)
Vibe Kanban (@LouisKnightWebb, 361 users in 24h at launch; endorsed by @addyosmani): kanban columns as agent states; *"Creating a task on the board and Claude starts working and streams output! So. slick."* (@housecor). Claude Squad (@moofeez): *"Why settle for one Claude Code when you can run ten in parallel?"* — tmux + git workspaces. Conductor (Mac, @charlieholtz): parallel agents over worktrees, later raised $22M. Claudia→Opcode (@mufeedvh/@getAsterisk): 15k+ GitHub stars proves demand for CC GUIs. Official CC now has Teams/Agent Swarms (@bcherny, "use a lot of tokens"), parallel-subagent Plan Mode, and dynamic workflows running "hundreds of parallel subagents" (@claudeai, May 2026) — meaning multi-agent timelines will get 10x more crowded; visualizing swarm hierarchy + parallelism over time is where the puck is going.

---

## Design takeaways

### Visual (steal-able)
1. Dark is the default register of this entire genre — every screenshot praised (Mission Control, Agent View, Omnara, Vibe Kanban) is a dark UI with status-color accents. "Jarvis-style" is the explicit fantasy users cite (@morganlinton: "Build a Jarvis-style dashboard for your OpenClaw agent").
2. Context gauge green→amber→red is the single most-shared visual element (Claude HUD). Make it a per-session radial/bar always visible; auto-compact threshold (80%) marked on the gauge (@dani_avila7 built a statusline just for that).
3. Triage grouping beats chronology: Agent View groups sessions by "running / blocked on you / done". "Blocked on you" (needs approval/input) deserves the loudest treatment — badge count, accent color, maybe sound. This is the #1 attention problem people describe (agents stuck on a permission prompt for hours — @GitHub_Daily on Happy Coder).
4. Per-session vitals row: model, git branch, context %, current tool, running subagents, todo progress, session duration, 5-hour block timer, burn rate. All nine have shipped in popular statuslines/HUDs.
5. Event stream rows color-coded by session/app with event-type chips (PreToolUse/PostToolUse/Stop/SubagentStop) — disler's pattern; pair each PreToolUse with its PostToolUse result inline (agents-observe).
6. Agent hierarchy tree: parent→subagent spawn lineage (agents-observe's headline feature; PI's sessions literally are trees). A collapsible tree or swimlane timeline per agent with spawn edges.
7. Cost theater: big-number tiles (today's tokens, $ API-equivalent, sessions, turns) + Chart.js-style daily bars split by model (phuryn). "What your Max plan saved you" is a delight stat.
8. Kanban as optional lens (Vibe Kanban / Mission Control) — tasks move columns as agents progress; not core for observability but the most-understood metaphor for orchestration.
9. Floating mini-panel mode ("All your AI coding sessions in one floating panel" — @GithubProjects) — a compact always-on-top view is a distinct, loved form factor.

### Architectural
1. Ingest = CC hooks (now HTTP hooks, first-party) POSTing all 12 lifecycle events to our server; PLUS passive tail of `~/.claude/projects/*.jsonl` for history/cost (phuryn, Sniffly, ccusage all read these). Two complementary pipes: hooks for real-time, JSONL for backfill/stats. OTel exporter exists for org-grade metrics but is metrics-only — hooks give richer event semantics.
2. Tag every event with session_id + source app + agent/subagent identity (issue #16424 proves payloads alone are insufficient; disler solves with explicit source-app tagging).
3. SQLite is the consensus store for local-first (disler, phuryn, builderz-labs); WebSocket/SSE push to the UI (Convex's reactive model is why Mission Control feels alive; SSE specifically praised in PI's /glance).
4. Observe, don't wrap: keep the terminal authoritative (steipete). Optional control actions (approve permission, reply, stop) come later via HTTP-hook responses / Remote Control-style relays — Omnara's "communicative teammates, respond to their questions instantly" framing.
5. Auto-detect agent runtimes + auth status for the registry (Mission Control's praised onboarding).
6. Include an error-taxonomy analytics page (Sniffly's "Content Not Found 20–30%" insight made it famous) — dashboards + per-run traces, both (Sentry's dichotomy).

---

## Assets saved
- `__references\articles\x-disler-multi-agent-observability-repo.html` — canonical hooks→dashboard OSS repo (IndyDevDan)
- `__references\articles\x-k1rallik-agent-view-thread.html` — Agent View "command center" thread
- `__references\articles\x-daniavila-cc-analytics-dashboard.html` — claude-code-templates analytics dashboard launch post
- `__references\articles\x-chiphuyen-sniffly.html` — Sniffly launch post (error analytics)
- `__references\articles\x-pawelhuryn-local-usage-dashboard.html` — JSONL→SQLite→Chart.js local cost dashboard post
- `__references\articles\x-jacobsklug-mission-control-levels.html` — 3 maturity levels of mission controls
- `__references\articles\x-jarrodwatts-claude-hud.html` — Claude HUD launch post
- `__research\tweets_extracted.md` — verbatim text archive of ~55 posts (oembed-recovered)

Note: x.com single-file saves render the post via page title/og-meta (body is login-walled); verbatim text for all posts is preserved in tweets_extracted.md.
