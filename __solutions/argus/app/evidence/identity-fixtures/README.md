# Identity fixtures (§4.2a — "fixtures, not assumptions")

Verbatim samples vendored from the live development machine on **2026-06-10**. The §4.2a
identity & attribution matrix is backed by these — claims about line fields are fixtures, not
assumptions. Parser tests (Tasks 2–4, 14) read these files directly.

Private content is acceptable here: this is a single-user repo under the §0 perimeter-trust model.

| File | Source path | Provenance |
|------|-------------|------------|
| `cc-transcript.jsonl` | `~/.claude/projects/E--Workspace-…/3fc4ce78-….jsonl` | CC **2.1.170/2.1.172**; one verbatim line per observed `type` (first occurrence). Types: last-prompt, mode, permission-mode, attachment, file-history-snapshot, user, ai-title, assistant, queue-operation, system. |
| `cc-subagent.jsonl` | `~/.claude/projects/E--Workspace-…/fa0f…/subagents/agent-a0581b8d9b5d2894e.jsonl` | First 3 lines of a real subagent transcript. |
| `cc-agent-meta.json` | sibling `agent-a0581b8d9b5d2894e.meta.json` | `{agentType, description, toolUseId}` — no end marker, no timestamps. |
| `cc-registry.json` | `~/.claude/sessions/31212.json` | Live registry row; `pid`/`sessionId`/`cwd`/`updatedAt` (epoch ms). |
| `cc-task.json` | `~/.claude/tasks/<sessionId>/1.json` | Real task-board file. |
| `pi-session.jsonl` | `~/.pi/agent/sessions/--E--…/<ts>_<uuid>.jsonl` | PI **0.78.1**, v3 format; one verbatim line per type. Types: session, model_change, thinking_level_change, message:user, message:assistant, message:toolResult. |
| `cc-hook-stdin.jsonl` | **docs-derived** (see flag) | One JSON line per §3.1 hook event (all 14), shaped per the CC hooks schema. NOT live-captured. |

## FLAG (Task 0): hook-stdin fixtures are docs-derived

`cc-hook-stdin.jsonl` is shaped from the CC hooks schema, not captured from a live shim —
capturing live requires installing the shim first (circular at this point in the build). The
shim characterization tests (Task 10) and the `wrapRawCcHook` tests already pin the server-side
contract; a live-capture refresh is a one-line follow-up once the installer (Task 12) lands.
