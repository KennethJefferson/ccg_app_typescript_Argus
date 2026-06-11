# 05 — The "Agent OS" / Agent-Command-Center Product Landscape: Design Language Survey

Research date: 2026-06-10. Agent angle: what do the slickest agent dashboards look like in 2025-2026, including YouTubers' "agent OS" products (free and paywalled), and what design recipe should OUR dark, Docker-hosted mission-control dashboard for Claude Code + PI steal from them.

Two design references were cloned and code-audited (Archon, opcode); everything else surveyed via landing pages, docs, and marketing.

---

## Sources

Cloned + code-audited:
- coleam00/Archon (v2 rewrite, `dev` branch) — `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__references\repos\Archon`
- coleam00/Archon V1 ("the famous Tron UI") — fetched branch `archive/v1-stable`, files read via `git show FETCH_HEAD:archon-ui-main/...` in the same clone
- getAsterisk/opcode (ex-"Claudia") — `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__references\repos\opcode`
- disler/claude-code-hooks-multi-agent-observability (IndyDevDan; cloned by sibling agent) — `__references\repos\claude-code-hooks-multi-agent-observability`

Web:
- https://www.omnara.com/ — Omnara "The command center for your coding agents" (YC S25)
- https://conductor.build/ + https://docs.conductor.build/ — Conductor Mac app
- https://imbue.com/sculptor/ + https://imbue.com/blog/sculptor-announce — Sculptor "The missing UI for coding agents"
- https://www.terragonlabs.com/ + https://github.com/terragon-labs/terragon-oss — Terragon (shut down 2026-02-09, open-sourced)
- https://www.agno.com/agentos + https://docs.agno.com/agent-os/control-plane — Agno AgentOS control plane (os.agno.com)
- https://vibekanban.com/ + https://github.com/BloopAI/vibe-kanban — Vibe Kanban (Bloop shut down 2026-04-10; project now community OSS, Apache 2.0)
- https://buildermethods.com/agent-os + https://github.com/buildermethods/agent-os — Brian Casel Agent OS
- https://www.warp.dev/ + docs.warp.dev (vertical tabs, agent panes) — Warp
- https://devin.ai/ + docs.devin.ai — Devin (Cognition)
- https://cursor.com/ + changelog — Cursor background/cloud agents
- https://developers.openai.com/codex/cloud — OpenAI Codex cloud UI
- https://dynamous.ai/ — Cole Medin's paid community (Archon V2 alpha released there first)
- https://www.skool.com/new-society/about — David Ondrej "New Society"; https://agentlocker.ai/agent/vectal-ai + skywork.ai Vectal review — Vectal
- https://www.skool.com/ai-foundations/about + https://aifoundations.io/ — AI Foundations (Drake Surach)
- https://www.skool.com/ai-automation-agency-hub-8466 — Liam Ottley AAA Hub
- https://x.com/cole_medin/status/1955783985033887855 (Archon "OS for AI coding" launch), https://x.com/cole_medin/status/1949909005800751399 (V2 alpha paywalled-first inside Dynamous)

---

## Product-by-product design notes

### 1. Archon V1 (Cole Medin) — the iconic "neon command center" (archive/v1-stable)
The UI everyone screenshots in YouTube thumbnails. Code audited from `archon-ui-main/`:
- Stack: React + Vite + Tailwind v4 (`@theme` CSS config), framer-motion present in features.
- Layout: floating 72px icon-only left rail (`rounded-xl` pill, neon logo), main content over a full-page `neon-grid` background — 40px purple grid lines (`#a855f730` in dark) like a Tron light-grid floor.
- Palette: TRUE BLACK dark mode (`--background: 0 0% 0%`), purple primary `hsl(271 91% 65%)` (#a855f7), plus named "Tron accents": blue #3b82f6, green (emerald), pink #ec4899, cyan, orange. Color = entity type (knowledge/projects/tasks...).
- Signature component — the edge-lit glass card (`components/ui/Card.tsx`):
  - `backdrop-blur-md` + vertical gradient `dark:from-white/10 dark:to-black/30` (the glass)
  - a 2px accent "light bar" across the card top (`before:` element) carrying a hard neon glow: `shadow-[0_0_20px_5px_rgba(168,85,247,0.7)]`
  - a 64px gradient wash bleeding down from the bar (`after: h-16 from-purple-500/20 to-purple-500/5`)
  - accent-tinted border at /30 alpha; deep black drop shadows that deepen on hover (`transition-all duration-300`)
- Nav active state: 2px neon underline bar + glowing accent ring on the icon (same glow recipe).
- Even scrollbars are themed: gradient blue thumbs with `box-shadow: 0 0 4px hsl(blue/0.5)` glow.
- Motion: `pulse-glow` keyframes (breathing 20-60px box-shadows), shimmer keyframe, `prefers-reduced-motion` respected.
- Premium-factor: every interactive element is "powered on" — light appears to be emitted by the UI, not painted on it.

### 2. Archon V2 (current repo, what Dynamous members got first) — matured brand, calmer console
Complete rewrite (Bun + Hono + React 19 + Tailwind v4 + shadcn/Radix + Zustand + TanStack Query + react-resizable-panels + @xyflow/react for DAG graphs). The Tron look was retired for a brand system (`packages/docs-web/public/brand/app.css`, scoped console port in `packages/web/src/experiments/console/theme.css`):
- Palette: cool charcoal surfaces at hue 265, OKLCH ladder — bg `oklch(0.145 0.006 265)` → surface 0.175 → elevated 0.205 → hover 0.225; borders 0.275/0.355. NOT pure black.
- Brand = a duotone gradient: magenta `oklch(0.64 0.295 330)` (#ED10EC) → violet `oklch(0.56 0.215 305)` → teal `oklch(0.755 0.165 168)` (#06CE94), 135deg. Used sparingly: gradient-clipped wordmark (`.brand-text`), CTA bars, focus rings, `--shadow-brand` (magenta glow `0 8px 32px -8px`).
- Status system deliberately separate from brand: running = electric blue `oklch(0.72 0.155 245)`, success = brand teal, warning = amber, error = hot red — each with a `-soft` 14%-alpha tint for chip/badge backgrounds.
- Typography: Geist + Geist Mono with `font-feature-settings: 'ss01','cv11'`, body letter-spacing -0.005em, headings -0.028em. 14px base. Mono for run IDs, node names, tool names.
- Console layout (`experiments/console/`, the default route): left ProjectRail, run-feed center, detail panes; components named like a broadcast control room: `ActiveRunCard`, `RunStream`, `RunGraphPanel` (xyflow DAG), `ArtifactPanel`, `ApprovalPanel`, `StatusStrip`, `LiveDot`, `WorkingIndicator`, `FilterChips`, `KeymapHelp` (keyboard-first), `WorkflowDock`.
- Signature micro-patterns (code-verified):
  - `LiveDot` — broadcast "on air" dot: solid core + `animate-ping` radiating ring in the running-blue.
  - `StatusStrip` — 4px status-colored strip flush-left on every run card (pulses while running).
  - ActiveRunCard shows current node + tool in mono with a blinking cursor after the last tool name ("still working").
  - Inline approval: paused runs render Approve/Reject + context input inside the card; approvals also promote to a pending-input banner at the top of the feed.
- Premium-factor: restraint — one loud gradient on a disciplined charcoal ladder, status legible from across the room.

### 3. opcode (getAsterisk, ex-Claudia) — the monochrome luxury desktop GUI for Claude Code
Tauri 2 + React 18 + Vite 6 + Tailwind v4 + shadcn/Radix + framer-motion. Code audited (`src/styles.css`, `src/components/`):
- Window itself is part of the design: transparent Tauri window, whole app clipped to `--radius-lg` rounded corners (`clip-path: inset(0 round ...)`), custom titlebar (`CustomTitlebar.tsx`) → feels like a native premium Mac app even on Windows.
- Palette: strict near-monochrome dark slate, hue 240 at chroma 0.01 — bg `oklch(0.10 0.01 240)`, card 0.14, secondary 0.18, border 0.20. NO colored accent: primary buttons are WHITE-on-dark (`--color-primary: oklch(0.95...)`, Vercel-style inversion). Color only appears as status (green `oklch(0.72 0.20 142)`, destructive red).
- Typography: Inter variable (local TTF, weights 100-900), system mono stack. Tight type scale defined as tokens (12→48px).
- Layout: browser-style top tab bar (`TabManager`/`Topbar`) over per-tab content; projects → session lists → session view; floating prompt input docked at bottom.
- Usage Dashboard (`UsageDashboard.tsx`) — the analytics screen people pay attention to: 4-up stat cards (Total Cost / Total Sessions / Total Tokens / Avg Cost-per-session) with `shimmer-hover` sweep effect; 5 tabs (Overview / By Model / By Project / By Session / Timeline); date-range chips (All/7d/30d); token breakdown 4-col mini-grid (input/output/cache write/cache read); per-model Badges ("Opus 4", "Sonnet 4"); paginated tables; data cached 10min.
- Motion/easter eggs: rotating Claude-spinner `◐◓◑◒` via `steps(4)` content animation; shimmer sweeps; `StartupIntro` boot animation; `NFOCredits` demoscene credits modal with CRT `scanlines` keyframes; screenshot `shutterFlash`; image fly-to-input animation; `TimelineNavigator` for checkpoint time-travel.
- Premium-factor: severe monochrome + perfect spacing + tiny delights (shimmer, spinner glyph, scanline credits) = "Apple-grade tool, hacker soul".

### 4. Omnara (YC S25) — "command center for your coding agents", mobile-first
- Landing: dark warm near-black `#121010`, white text, layered frosted surfaces of white alpha (`#ffffff0d` → `#ffffff26` stacked), Inter; accent is amber/orange (#f59e0b, #f97316) with red (#ef4444) reserved for attention states.
- Product: web dashboard + iOS/Android/Watch apps mirroring live CLI sessions; session list with status; chat-style agent feed; push notifications when an agent asks a question; "Omnara Voice" two-way voice control; parallel agents + worktrees in a desktop app.
- Layout: mobile-card paradigm — every agent session is a card/chat thread; web dashboard is a session list + conversation pane (not dense grids).
- Premium-factor: "your agents in your pocket" — the live mirror across phone/watch/web IS the wow; UI itself is friendly dark with amber warmth, not techy neon.

### 5. Conductor (conductor.build) — Mac-native parallel-agent orchestra
- Geist Sans + Menlo mono; warm charcoal darks (#141110, #121212) with white-alpha overlays; purple accent pair #c07eff / #ac4bff; "fff on black" masked top-nav scroll effects.
- Layout: Mac three-pane — left sidebar of workspaces (each an isolated git worktree running CC/Codex/Cursor), center chat/terminal of the selected agent, right context/diff panel; archived workspace rows with status chips.
- Signature: at-a-glance fleet view ("see what your agents are working on at a glance"), per-workspace diff review + PR + merge without leaving the app; Linear/GitHub ticket pull-in.
- Premium-factor: feels like Linear-for-agents — native macOS polish, warm dark, restrained purple, zero clutter. Free (BYO Claude/Codex subscription).

### 6. Sculptor (Imbue) — "the missing UI for coding agents", container-safe parallelism
- Desktop app (Mac/Linux, beta, free). Each agent in its own Docker container — directly relevant to our Docker-hosted concept.
- Layout: agent list left (parallel tasks with status), center conversation + plan, right diff/file view; "Pairing Mode" button syncs a container's work into your local repo/IDE in real time — the hero interaction.
- Design language (site + screenshots): clean light-neutral marketing with product shots in soft dark; understated, research-lab typography; emphasis on safety affordances (instruction audits, suggestions flagging misleading agent behavior) surfaced as inline callout chips.
- Premium-factor: trust UX — fork-a-conversation, audit trails, "merge when ready" — the design sells safety, not spectacle.

### 7. Terragon (terragonlabs.com) — cloud background-agent dashboard (shut down 2026-02-09, now OSS)
- Was: task list web dashboard (terry CLI + web + GitHub @mentions + mobile); each task = card with live status streaming, auto-branch, checkpointed commits, AI-generated PRs; browser notifications on completion.
- Design: minimal dark dashboard, task-row centric, status pills; closest prior art to "kick off N cloud tasks, watch them stream".
- Lesson more than look: the open-sourced `terragon-oss` is a study resource for run-feed UX; also a market warning — pure orchestration dashboards struggled to monetize (Terragon and Bloop/Vibe-Kanban both folded in 2026).

### 8. Agno AgentOS (agno.com/agentos, os.agno.com) — the literal "AgentOS" product
- The enterprise-grade realization of the name: a control plane web app connecting browser→your runtime (no data proxied — privacy as a design feature).
- Layout: left nav (Agents / Teams / Workflows / Sessions / Knowledge / Memory / Evals / Metrics), center chat/test surface, right agent-selector panel; trace viewer drills into tool calls + model latencies (TraceNode hierarchy = collapsible span tree).
- Marketing design: Inter/Inter Display + Geist Mono, electric blue #1863dc on white for the site; the product control plane ships a clean dark mode with the same blue.
- Premium-factor: observability depth — sessions, traces, evals, metrics as first-class nav items. This is the most complete "agent OS" information architecture to crib from.

### 9. Vibe Kanban (BloopAI) — kanban as the agent-orchestration metaphor
- IBM Plex Sans + IBM Plex Mono; rust/terracotta accent (#be5b3a) on paper-light AND dark themes; deliberately utilitarian "engineering paper" vibe.
- Layout: kanban board (To Do / In Progress / In Review / Done) where each card is an agent task; opening a card reveals workspace: dedicated branch, terminal, dev-server preview pane with built-in browser/devtools, diff review with inline comments; supports 10+ agents (CC, Codex, Gemini CLI, Amp, Cursor...).
- Premium-factor: the metaphor itself — PM board fused with live terminals; "plan and review are the job now" philosophy. Now community-maintained OSS — clone-worthy if we want kanban.

### 10. Warp — agent fleet management inside a terminal
- Inter + DM Mono; near-black #0B0B0B with violet-tinted panels #1C1A26; signature lilac/pastel-violet accent #BDA6F7/#C7AEFF; "UI surface" system = theme bg + white overlay + outline for consistent elevation on any theme.
- Agent UX: unified new-tab menu (agent tab / terminal tab / cloud agent / worktree config); vertical tabs sidebar for running many agents with visible per-session state; every pane shows metadata chips — cwd, git branch, agent status badge (in-progress/done/errored/blocked), diff stats, PR badge; third-party agents (CC, Codex, Gemini) keep their brand icon+color on the badge.
- Premium-factor: pane-metadata density done elegantly — you can scan 8 panes and know exactly which agent needs you; pastel accent keeps it calm.

### 11. Devin (Cognition) — the agent-native cloud IDE
- Inter + IBM Plex Mono; marketing in pale engineered blues (#267ee2 steel blue on light); product = dark workspace panes (#202020-#272727).
- Layout: left chat thread with Devin, right tabbed workspace: Plan (editable task plan), Editor (VS Code-style), Shell (real bash), Browser (real Chrome), with draggable chat/workspace split; Session Manager lists all parallel Devins filterable by PR status/user/playbook/tags; live architecture diagrams.
- Premium-factor: "watch the employee work" — the multi-surface workspace (plan+editor+shell+browser) makes the agent's labor visible and inspectable.

### 12. Cursor background/cloud agents + OpenAI Codex cloud — the big-lab patterns
- Cursor: Ctrl+E agents panel; agents list as control panel rows across repos; 2026 "Cloud Agents with Computer Use" — each agent gets desktop+browser, records a 30s video demo of its work for review (video-as-diff!); Design Mode overlays. Aesthetic: Cursor's signature near-black with subtle gradients and crisp white type.
- Codex cloud (developers.openai.com/codex/cloud): task list → per-task log + diff view; repo/setup/tooling pickers; to-do-list progress tracking inside a task; screenshots attached to tasks/PRs. Aesthetic: OpenAI's austere mono-accented minimalism.
- Takeaway from both: the unit of UI is the TASK (not the session): kick off → watch progress states → review diff/video → apply/PR.

### 13. The YouTuber "agent OS" paywall landscape (who actually sells what)
- Cole Medin — Archon is free OSS, but V2 alpha shipped first inside his paid Dynamous AI Mastery community ($70/mo, workshops $195 extra; AI Agent Mastery + Agentic Coding courses). The "early access inside the community" paywall pattern. Archon's UI is the de-facto design benchmark in this scene.
- Brian Casel (Builder Methods) — "Agent OS" is a free, open-source spec-driven development FRAMEWORK (markdown standards + slash commands + Claude Code Skills integration). NO dashboard/UI component at all. Paid layer = Builder Methods training/community ("Design OS" product also markdown/template-based). Site design: warm cream (#fdfbf6/#f7e4d2), orange #ea580c, Onest font — friendly educator, not mission control.
- David Ondrej — Vectal ($30/mo SaaS): dark minimal productivity-agent app (task list + chat with model picker: Sonnet, DeepSeek R1...), marketed as "future of productivity"; plus "New Society" Skool ($97/mo, 150+ modules, Hermes Agent course). UI is a clean dark task app, not an observability surface.
- Drake Surach (AI Foundations) — Skool $97/mo; n8n-centric Agents & Automations Masterclass + Notion-template "command centers". No real dashboard product; the "OS" is Notion + n8n canvases.
- Liam Ottley — free AAA Hub Skool (305k+ members) + paid accelerator; SaaS is Agentive (white-label agency chatbot platform, light SaaS UI). No coding-agent mission control.
- Ras Mic — ships open-source "I built X" demo apps on YouTube; no distinct paywalled agent-OS product found in public search.
- IndyDevDan (disler) — claude-code-hooks-multi-agent-observability: free OSS Vue 3 dashboard (hook events over WebSocket): per-agent swim lanes, event timeline rows color-coded per session, LivePulseChart (live activity bars), filter panel, chat-transcript modal, user-switchable theme manager. Functional hacker aesthetic (default Vite dark, emoji glyphs) — the feature list is the steal, not the styling. His paid layer is courses (Tactical Agentic Coding).
- Net: NOBODY in the YouTuber tier sells a polished paywalled mission-control dashboard. The paywalls guard courses/communities/templates; the dashboards themselves are OSS. The design bar is set by funded products (Conductor, Omnara, Warp, Devin, Sculptor) and by Archon/opcode in OSS.

---

## Design-language matrix

| Product | Layout | Palette | Typography | Signature components | Premium-factor |
|---|---|---|---|---|---|
| Archon V1 (Tron) | Floating 72px icon rail + neon-grid backdrop | True black + purple #a855f7; blue/green/pink/cyan accents per entity | System sans + glow everything | Edge-lit glass cards (2px glowing top bar + blur + tinted wash), glowing scrollbars, pulse-glow | UI appears to emit light |
| Archon V2 console | Project rail → run feed → detail panes; resizable | Charcoal hue-265 OKLCH ladder; magenta→violet→teal brand gradient; blue=running teal=success | Geist / Geist Mono, ss01+cv11, tight tracking | LiveDot (ping), 4px StatusStrip, blinking tool cursor, inline ApprovalPanel, xyflow DAG, FilterChips, KeymapHelp | One loud gradient, otherwise total restraint |
| opcode | Browser-style tabs + topbar; floating prompt dock | Monochrome slate hue-240, bg oklch 0.10; WHITE primary buttons; color = status only | Inter variable 100-900, token type scale | 4-up shimmer stat cards, 5-tab usage analytics, ◐◓◑◒ spinner, checkpoint TimelineNavigator, NFO scanline credits, rounded transparent window | Apple-grade severity + tiny delights |
| Omnara | Session cards / chat threads; mobile-first mirror | Warm near-black #121010, frosted white-alpha layers, amber #f59e0b accent | Inter | Live session mirror across web/phone/watch, push "agent needs you" notifications, voice mode | Agents in your pocket |
| Conductor | Mac 3-pane: workspace list, chat/terminal, diff panel | Warm charcoal #141110, purple #c07eff/#ac4bff | Geist Sans + Menlo | Worktree workspace rows w/ status, in-app diff→PR→merge, Linear/GitHub intake | Linear-for-agents native polish |
| Sculptor | Agent list → conversation+plan → diff pane | Soft dark product shots, neutral lab styling | Clean grotesque + mono | Docker container per agent, Pairing Mode sync, instruction-audit callouts, forkable conversations | Trust & safety UX |
| Terragon (RIP) | Task-row dashboard + streaming detail | Minimal dark, status pills | — | Auto-branch per task, checkpointed pushes, AI PRs, browser notifications | Fire-and-forget cloud fleet |
| Agno AgentOS | Left nav (Agents/Sessions/Traces/Evals/Metrics) + chat + selector | White + electric blue #1863dc (site); clean dark control plane | Inter/Inter Display + Geist Mono | Collapsible trace/span tree w/ latencies, session browser, evals, browser→runtime privacy | Deepest observability IA |
| Vibe Kanban | Kanban board → card opens workspace w/ terminal+preview | Paper light/dark, rust #be5b3a | IBM Plex Sans/Mono | Agent task cards by column, dev-server preview w/ devtools, inline diff comments, 10+ agent switcher | The kanban metaphor itself |
| Warp | Vertical tabs / split panes, panel toggles in header | Near-black #0B0B0B, violet panel #1C1A26, lilac #BDA6F7 | Inter + DM Mono | Pane metadata chips (cwd/branch/diff/PR), agent status badges w/ brand colors, unified new-agent menu | Fleet-scan density, calmly |
| Devin | Chat left + tabbed workspace (Plan/Editor/Shell/Browser) | Steel blue marketing; #202020 dark workspace | Inter + IBM Plex Mono | Editable plan, real browser pane, Session Manager w/ tags/filters, live arch diagrams | Watch the employee work |
| Cursor cloud agents | Ctrl+E panel; agents-list control panel | Cursor near-black, subtle gradients | — | Computer-use desktop per agent, 30s video demo of work, multi-repo parallel rows | Video-as-diff review |
| Codex cloud | Task list → log + diff | OpenAI austere minimal | Mono-accented | Repo/env pickers, in-task to-do progress, screenshot attachments | Lab-grade austerity |
| Vectal (Ondrej, $30/mo) | Task list + agent chat | Dark minimal | — | Model picker (Sonnet/R1), auto-prioritized tasks | Hype-driven simplicity |
| Builder Methods Agent OS | No UI — markdown framework | Cream + orange (site) | Onest | Standards injection, spec shaping, CC Skills | Honest: it's a methodology |
| IndyDevDan observability | Single-page event feed | Default dark + per-session colors | System | Agent swim lanes, LivePulseChart, event rows, theme manager | Feature checklist, not looks |

---

## Design takeaways for OUR dashboard (the "sexy" recipe)

The pattern across everything premium in 2025-2026: **calm charcoal architecture + ONE saturated signature + broadcast-style liveness + mono-for-machine-data.** Neon-everything (Archon V1) reads as 2025 YouTube thumbnail; the field moved to restraint with surgical glow (Archon V2, Warp, Conductor). Recommended recipe:

1. Surfaces: OKLCH charcoal ladder on a single cool hue (steal Archon V2's hue-265 ramp: bg 0.145 → surface 0.175 → elevated 0.205 → hover 0.225; borders 0.275/0.355). NOT pure black; depth comes from the ladder + shadow, not borders alone. Optional: opcode's rounded-corner clipped window/frame for a native feel in the browser shell.
2. One brand gradient, used like jewelry: pick a duotone (e.g. CC orange→PI violet, or magenta→teal a la Archon) for: wordmark (gradient-clipped text), primary CTA, focus rings, and ONE glow shadow (`0 8px 32px -8px brand/30`). Everywhere else stays monochrome — opcode proves white-on-dark primary buttons feel expensive.
3. Status is its own color system, never the brand: running = electric blue with animated ping, success = teal/green, waiting-on-human = amber, error = hot red; each with a 14%-alpha `-soft` tint for chips. Steal Archon's `LiveDot` (animate-ping broadcast dot) and 4px left `StatusStrip` on every session card — instantly scannable across a wall of cards.
4. Typography: Geist or Inter for UI (tight tracking, ss01/cv11 if Geist) + a real mono (Geist Mono / JetBrains Mono / IBM Plex Mono) for EVERYTHING machine-emitted: session ids, tool names, paths, token counts, costs. The sans/mono contrast IS the "mission control" look. 13-14px base, dense.
5. Liveness theater (the part that makes demos go viral):
   - blinking cursor after the live tool name (Archon V2's ActiveRunCard trick)
   - the Claude `◐◓◑◒` steps(4) spinner for working states (opcode)
   - a LivePulseChart strip of events/min (IndyDevDan)
   - shimmer sweep on stat cards on hover (opcode)
   - subtle scanline or neon-grid texture ONLY on empty states/hero zones (V1 heritage, tastefully)
6. Information architecture (from Agno + Warp + Devin): left rail = Agents / Sessions / Runs / Usage / Traces / Settings; center = live session feed (cards w/ status strips); right/drawer = detail: transcript, collapsible tool-call span tree with latencies, diff. Per-pane metadata chips a la Warp (cwd, branch, model, tokens, cost, PR). Agent identity chips carry brand color: CC = Anthropic orange-ish, PI = its own hue (Warp does brand-colored badges per CLI).
7. Money screen: a 4-up stat header (Cost / Sessions / Tokens / Active now) + date-range chips + tabbed breakdowns (model/project/session/timeline) — copy opcode's UsageDashboard structure wholesale.
8. Keyboard-first + approvals inline: KeymapHelp overlay, FilterChips, and Archon's inline Approve/Reject with promoted pending-input banner — "agent needs you" must be the loudest thing on screen (Omnara's whole pitch).
9. Motion rules: 150-300ms ease-out, slide-up on cards, ping/pulse reserved for genuinely-live things, `prefers-reduced-motion` respected (V1 already did).
10. Market positioning note: every paywalled "agent OS" is courses/templates; every real dashboard is free/OSS. The differentiated, demo-able thing is exactly what we're building — a genuinely beautiful local mission control for CC + PI. Design bar = Conductor/Warp polish + Archon V2 tokens + opcode analytics + IndyDevDan's event-feed soul.

---

## Assets saved

Repos (cloned, depth 1):
- `__references\repos\Archon\` — v2 codebase; brand tokens at `packages\docs-web\public\brand\app.css` + `foundation.html`; console UI at `packages\web\src\experiments\console\` (theme.css, ActiveRunCard.tsx, LiveDot.tsx, StatusStrip.tsx...); app tokens at `packages\web\src\index.css`. V1 Tron UI available in-clone via `git show FETCH_HEAD:archon-ui-main/...` (branch `archive/v1-stable` fetched; key files: `src/index.css`, `src/components/ui/Card.tsx`, `src/components/layout/Navigation.tsx`).
- `__references\repos\opcode\` — design tokens `src\styles.css` (incl. all keyframes: rotate-symbol, shimmer, scanlines, trail-rotate); analytics `src\components\UsageDashboard.tsx`; tabs/titlebar `TabManager.tsx`, `CustomTitlebar.tsx`; checkpoints `TimelineNavigator.tsx`.

Saved pages (single-file, full rendered HTML) in `__references\articles\`:
- `agentos-omnara.html`
- `agentos-conductor.html`
- `agentos-builder-methods-agent-os.html`
- `agentos-sculptor-imbue.html`
- `agentos-agno-agentos.html`
- `agentos-vibe-kanban.html`
- `agentos-warp.html`
- `agentos-devin.html`
