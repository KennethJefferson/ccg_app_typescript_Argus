# ARGUS Capture Plane (Plan 2 of 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The capture plane — CC/PI file parsers, the polling tailer with deterministic replay-safe event ids, registry liveness, `agents`/`tasks` maintenance, the CC hook shim, the PI extension, and the safe/reversible installers — so a running ARGUS server observes this machine's real Claude Code + PI activity with zero emitter-side risk (G3).

**Architecture:** Pure parsers (file line → envelope drafts) feed a tailer that runs inside the server process and pushes through the existing shared pipeline (`app.ctx.pipeline.ingest`, §2/[B5]). Tail event ids are deterministic uuid-shaped sha1 digests (replay = `INSERT OR IGNORE` no-op, [B9]). Host-side emitters (shim, extension) are dumb, contained, and fail-open-to-silence. Installers are parse-and-merge with CAS atomic writes (§12.13).

**Tech Stack:** Bun 1.3.x (bun:sqlite, bun test), Zod, chokidar ^4 (polling mode — new dep). Shim/installers are plain Node ESM `.mjs` (no deps — they run under the user's node, not bun). PI extension is a single `.ts` with **type-only** imports (erased at runtime; PI loads it in-process).

**Normative spec:** `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__solutions\argus\design\DESIGN.md` (v2.1). Tasks cite `§N`. **Appendix B errata are BINDING**; this plan discharges B1, B2, B9, B11 (and respects B4/B7). Where this plan and DESIGN.md conflict, DESIGN.md wins — flag the conflict, don't silently pick.

**Deviation protocol:** every task that says "FLAG:" names a spot where the live evidence (below) forced an interpretation or a deviation from the design's letter. Implementers: implement as written HERE, and report the flag in your completion message so the controller can fold it into DESIGN.md Appendix B as a numbered erratum. Do not improvise additional deviations silently.

**Roadmap context (not this plan):** Plan 3 = web UI (§9). Plan 4 = ops (Docker/compose/batch wrappers/verify.bat tiers/egress smoke, §10). The `.bat` wrappers for the installers are Plan 4; the installer *logic and tests* are this plan.

---

## Verified live evidence (2026-06-10, this machine — fixtures, not assumptions)

The §4.2a matrix demands claims be backed by verbatim samples. These were verified against the live machine during planning; Task 0 vendors them into `evidence/identity-fixtures/`.

- **CC binary:** `claude --version` → `2.1.172`; the running session's registry row says `"version":"2.1.170"`. The design's 14-hook-event set was verified on 2.1.170; treat 2.1.x ⇒ THE_14 (conservative allowlist, §3.1).
- **CC registry** `~\.claude\sessions\<pid>.json` (rewritten wholesale, poll 2s): `{"pid":31212,"sessionId":"5782a940-…","cwd":"E:\\Workspace…","startedAt":1781104869405,"version":"2.1.170","peerProtocol":1,"kind":"interactive","entrypoint":"cli","status":"busy","updatedAt":1781136821172}` — `updatedAt`/`startedAt` are **epoch ms**, not ISO.
- **CC transcript** `projects/<slug>/<sessionId>.jsonl` line `type` union observed: `user, assistant, attachment, system, ai-title, mode, permission-mode, last-prompt, queue-operation, file-history-snapshot`. Notes:
  - `assistant`: `{parentUuid, isSidechain, message{model, id:"msg_…", role, content[], stop_reason, usage{input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, …}}, requestId, uuid, timestamp, cwd, sessionId, version, gitBranch}`.
  - `user`: `{message{role,content}, uuid, parentUuid, promptId, isMeta?, timestamp, cwd, sessionId, gitBranch}`; tool results arrive as `message.content[]` blocks `{type:"tool_result", tool_use_id, content, is_error?}`.
  - content block types: `thinking{thinking,signature}, text, tool_use{id:"toolu_…", name, input, caller}, tool_result{tool_use_id, content, is_error?}`.
  - `ai-title`: `{type, aiTitle, sessionId}` · `mode`: `{type, mode, sessionId}` · `permission-mode`: `{type, permissionMode, sessionId}` · `last-prompt`: `{type, leafUuid, sessionId}` · `file-history-snapshot`: `{type, messageId, snapshot, isSnapshotUpdate}` (**no sessionId**) · `queue-operation`: `{type, operation, timestamp, sessionId, content}`.
- **CC subagents** `projects/<slug>/<sessionId>/subagents/agent-<id>.jsonl` + sibling `agent-<id>.meta.json` = `{"agentType":"general-purpose","description":"…","toolUseId":"toolu_…"}` — parent session comes from the **path**, not the meta file; meta has **no end marker and no timestamps**. A `tool-results/` sibling dir also exists (not watched in v1).
- **CC tasks** `~\.claude\tasks\<sessionId>\<n>.json`: `{"id":"1","subject":"…","description":"…","activeForm":"…","status":"in_progress","blocks":["2"],"blockedBy":[]}` + a `.lock` file (skip non-JSON).
- **CC settings hooks** (installer merge target): orca entries live under `hooks.<Event>` as `[{matcher?:"*", hooks:[{type:"command", command:"\"C:/…/claude-hook.cmd\""}]}]` — tool-ish events carry `matcher:"*"`, lifecycle events don't.
- **PI:** `@earendil-works/pi-coding-agent` **v0.78.1** (exact design pin) at `C:\nvm4w\nodejs\node_modules\@earendil-works\pi-coding-agent`. Extensions are auto-discovered from `~\.pi\agent\extensions\*.ts`, default-export a factory `(pi: ExtensionAPI) => void`; handlers are `(event, ctx: ExtensionContext)`. `ctx.sessionManager.getSessionId()`, `ctx.cwd`, `ctx.getSystemPrompt()`, `ctx.ui.setStatus(key, text|undefined)` all exist. The full `on()` surface includes every event the design subscribes (`session_start/_shutdown/_compact, before_agent_start, agent_start/_end, turn_start/_end, message_start/_update/_end, tool_call, tool_result, model_select`).
- **PI session v3** `~\.pi\agent\sessions\<slug>\<ts>_<uuid>.jsonl` — union across all 351 files on this machine: `session, model_change, thinking_level_change, message:user, message:assistant, message:toolResult` (**no** custom/branchSummary/compactionSummary/bashExecution observed — K9 applies). Shapes:
  - header `{type:"session", version:3, id, timestamp, cwd}` (id = canonical session_id);
  - `message:assistant` `{type:"message", id:"a2aac664", parentId, timestamp, message{role, content[], api, provider, model, usage{input, output, cacheRead, cacheWrite, totalTokens, cost{input,output,cacheRead,cacheWrite,total}}, stopReason, responseId}}` — **`responseId` lives at `message.responseId`**, the entry-level `id` is an 8-hex short id;
  - `message:toolResult` `{…, message{role, toolCallId, toolName, content, details, isError}}`; assistant content `toolCall` blocks are `{type:"toolCall", id, name, arguments}`;
  - `model_change` `{type, id, parentId, timestamp, provider, modelId}`.
- **zod `.uuid()`:** a 40-char sha1 hex **fails** `EnvelopeSchema.event_id`; an 8-4-4-4-12-shaped string **passes** (version nibble not enforced by the installed zod). Tail ids must therefore be uuid-shaped (Task 1).
- **Core seams (read these files before coding):** `app.ctx = { writer, derive, hub, pipeline }` (api.ts:710); `Writer.depth()/.bytes()` public; `pipeline.ingest(raw[]): IngestResult{accepted,rejected,dropped,backpressure,errors}`; `natKeyOf` chain CC `message.id → id`, PI `responseId → message.id → id` (election.ts:10, B2); `recordGap()`/`openGaps()` (gaps.ts); `stampCcCost` is **module-private** in api.ts (Task 15 exports it); `HOOK_KIND_MAP` module-level in api.ts (Task 15 exports it); derive hardcodes `liveness: { pidFreshMs: null, … }` (derive.ts:130, B9); `/api/status` + `/healthz` return stub `tailer: { watched: 0, lagMs: null, paused: false }` (api.ts:672/691).

---

## App location & conventions

- App root: `E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__solutions\argus\app\` (all paths relative to it). Suite must stay green: `bun test && bun run typecheck` after every task.
- Commit after every task: `feat(capture): …` / `fix(capture): …` / `test(capture): …`.
- Every test uses a fresh tmp DB / tmp dirs (`test/helpers.ts` has `tmpDb()`; add `tmpDir()` in Task 0). Pure functions take `nowMs`/injected deps — no `Date.now()` inside logic.
- **Never write to the real `~\.claude` / `~\.pi`** from tests. Fixtures only. The one manual live-smoke step (Task 15) is read-only.
- Parsers are PURE: `(parsedLine | fileText, identity, deps) → drafts + counters`. All fs work lives in `tail/`.

## File structure (locked here)

```
app/
  src/
    parsers/identity.ts   # §4.2a normalizeCwd, leafDir re-export, FileIdentity type
    parsers/cc.ts         # CC transcript line union → envelope drafts (§4.4 cc-tail column)
    parsers/cc-registry.ts# sessions/<pid>.json → liveness record (§3.4)
    parsers/cc-tasks.ts   # tasks/<sid>/N.json → task_update draft
    parsers/cc-meta.ts    # subagents/agent-*.meta.json → agent_start draft
    parsers/pi.ts         # PI v3 session line → envelope drafts (B2 responseId hoist)
    tail/ids.ts           # deterministic uuid-shaped tail event ids (§5.3, B9)
    tail/state.ts         # tail_state CRUD + tail_rows ghost bookkeeping (§3.3)
    tail/reader.ts        # incremental byte-offset reader, line cap, identity check
    tail/tailer.ts        # discovery sweep, admission/eviction, chokidar polling, pause/resume
    liveness.ts           # in-memory pid/registry liveness provider (B9)
    maintain.ts           # agents/tasks/title/git_branch maintenance from committed rows (B11)
    seq-gaps.ts           # PI seq-hole → gaps rows (§6.4)
  integrations/
    cc/argus-cc-shim.mjs        # no-deps node shim (§3.1, G3)
    cc/install-cc-hooks.mjs     # installer logic + CLI (§12.13)
    cc/uninstall-cc-hooks.mjs   # thin wrapper → same module, uninstall mode
    pi/argus-pi.ts              # PI extension (§3.2) — type-only imports
    pi/pi-types.d.ts            # minimal vendored PI extension types
    pi/install-pi-extension.mjs # atomic copy installer (§12.13)
    pi/uninstall-pi-extension.mjs
  evidence/identity-fixtures/   # verbatim vendored samples + README (§4.2a)
  test/ (new files)
    tail-ids.test.ts  parsers-cc.test.ts  parsers-cc-aux.test.ts  parsers-pi.test.ts
    maintain.test.ts  liveness.test.ts  tail-reader.test.ts  tailer.test.ts
    seq-gaps.test.ts  shim.test.ts  pi-ext.test.ts  installer-cc.test.ts
    installer-pi.test.ts  exhaustiveness.test.ts  identity.test.ts
```

---

### Task 0: Dep, fixtures vendoring, helpers

**Files:** Modify `package.json` (chokidar), `test/helpers.ts` (tmpDir). Create `evidence/identity-fixtures/*` + its README.

- [ ] **Step 1: Add chokidar**

Run from app root: `bun add chokidar@^4` → lockfile updates; `bun test` stays green.

- [ ] **Step 2: Vendor identity fixtures (§4.2a: "fixtures, not assumptions")**

Create `evidence/identity-fixtures/` by copying REAL artifacts from this machine. Use this PowerShell (adjust the session ids ONLY if the named files vanished; pick any other transcript with ≥1 assistant line):

```powershell
$fx = "E:\Workspace.Dev.ClaudeCode.Brainstorming\CreatingADashboard\__solutions\argus\app\evidence\identity-fixtures"
New-Item -ItemType Directory -Force $fx | Out-Null
$proj = "C:\Users\Tony Baloney\.claude\projects\E--Workspace-Dev-ClaudeCode-Brainstorming-CreatingADashboard"
# cc-transcript.jsonl: one line per observed type (first occurrence), verbatim
$src = "$proj\3fc4ce78-eea7-4120-abb5-eef8a5911aa4.jsonl"
$seen = @{}; $out = foreach ($l in Get-Content $src) { $t = ($l | ConvertFrom-Json).type; if (-not $seen[$t]) { $seen[$t] = 1; $l } }
$out | Set-Content "$fx\cc-transcript.jsonl"
# subagent transcript (first 3 lines) + its meta, registry, a task file
Get-Content "$proj\fa0fa7e5-5f25-4e59-9327-08abb7bc7d3b\subagents\agent-a0581b8d9b5d2894e.jsonl" -TotalCount 3 | Set-Content "$fx\cc-subagent.jsonl"
Copy-Item "$proj\fa0fa7e5-5f25-4e59-9327-08abb7bc7d3b\subagents\agent-a0581b8d9b5d2894e.meta.json" "$fx\cc-agent-meta.json"
Copy-Item "C:\Users\Tony Baloney\.claude\sessions\31212.json" "$fx\cc-registry.json" -ErrorAction SilentlyContinue
Get-ChildItem "C:\Users\Tony Baloney\.claude\tasks" -Directory | Sort-Object LastWriteTime -Desc | Select-Object -First 1 | ForEach-Object { Copy-Item "$($_.FullName)\1.json" "$fx\cc-task.json" }
# pi-session.jsonl: header + model_change + thinking_level_change + one user + one assistant + one toolResult (verbatim)
$pi = Get-ChildItem "C:\Users\Tony Baloney\.pi\agent\sessions" -Recurse -Filter *.jsonl | Sort-Object Length -Desc | Select-Object -First 1
$seen = @{}; $out = foreach ($l in Get-Content $pi.FullName) { $o = $l | ConvertFrom-Json; $t = $o.type + $(if ($o.message) { ":" + $o.message.role }); if (-not $seen[$t]) { $seen[$t] = 1; $l } }
$out | Set-Content "$fx\pi-session.jsonl"
```

If `cc-registry.json` was missed (CC closed), copy any `~\.claude\sessions\*.json` while a CC session runs — the test suite requires it.

- [ ] **Step 3: Hook-stdin fixtures (docs-derived, flagged)**

Create `evidence/identity-fixtures/cc-hook-stdin.jsonl` with one JSON line per §3.1 hook event, shaped per the CC hooks schema. Minimum fields per line: `{"hook_event_name":"PreToolUse","session_id":"5782a940-a75f-45c5-8edb-cb7f29cc2836","transcript_path":"C:\\Users\\Tony Baloney\\.claude\\projects\\E--Workspace-Dev-ClaudeCode-Brainstorming-CreatingADashboard\\5782a940-a75f-45c5-8edb-cb7f29cc2836.jsonl","cwd":"E:\\Workspace.Dev.ClaudeCode.Brainstorming\\CreatingADashboard","tool_name":"Bash","tool_input":{"command":"ls"},"tool_use_id":"toolu_fixture01"}` — write all 14 (`SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, Notification, Stop, SubagentStart, SubagentStop, PreCompact, TaskCompleted, TeammateIdle`), varying the event-specific fields (`tool_response` on PostToolUse, `notification_type:"permission_prompt"` on Notification, `trigger` on PreCompact).

FLAG (report at task end): hook-stdin fixtures are docs-derived, not live-captured (capturing live requires installing the shim first — circular). The shim test (Task 10) + wrapRawCcHook tests already pin the server-side contract; a live-capture refresh is a one-line follow-up once the installer lands.

- [ ] **Step 4: Fixture README + tmpDir helper**

`evidence/identity-fixtures/README.md`: provenance table — file, source path, capture date (2026-06-10), CC 2.1.170/2.1.172, PI 0.78.1, "verbatim; private content acceptable (single-user repo, §0 trust model)". Note `cc-hook-stdin.jsonl` is docs-derived (flag above).

Append to `test/helpers.ts`:

```ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Fresh scratch dir; caller cleans via the returned dispose. */
export function tmpDir(prefix = "argus-test-"): { path: string; dispose(): void } {
  const path = mkdtempSync(join(tmpdir(), prefix));
  return { path, dispose: () => rmSync(path, { recursive: true, force: true }) };
}
```

- [ ] **Step 5: Verify + commit**

Run: `bun test` → all green (no new tests yet, nothing broken). `git add -A && git commit -m "feat(capture): chokidar dep + identity fixtures vendored from live CC 2.1.170 / PI 0.78.1"`

---

### Task 1: tail/ids.ts — deterministic uuid-shaped tail event ids (§5.3, B9 ★)

The entire tail-replay dedup guarantee: same file line → same event_id → `INSERT OR IGNORE` no-op. `EnvelopeSchema.event_id` is `z.string().uuid()` — raw sha1 hex FAILS it (verified), so ids are sha1 digests formatted into uuid shape (version nibble forced to "4", variant to "a": deterministic, ~122 bits, zod-proof even if a future zod enforces RFC nibbles).

**Files:** Create `src/tail/ids.ts`, `test/tail-ids.test.ts`

- [ ] **Step 1: Failing test** (`test/tail-ids.test.ts`):

```ts
import { test, expect } from "bun:test";
import { uuidShape, tailEventId, tailOffsetEventId, contentEventId } from "../src/tail/ids";
import { EnvelopeSchema } from "../src/types";

test("uuidShape: 32 nibbles → 8-4-4-4-12 with forced version/variant", () => {
  const u = uuidShape("da39a3ee5e6b4b0d3255bfef95601890");
  expect(u).toBe("da39a3ee-5e6b-43b0-a325-5bfef9560189"); // ver nibble idx12='4', variant idx16='a', rest shifted from input
  expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("tailEventId: deterministic, uuid-shaped, schema-valid, distinct per input", () => {
  const a1 = tailEventId("cc", "sess-1", "uuid-line-1");
  const a2 = tailEventId("cc", "sess-1", "uuid-line-1");
  const b  = tailEventId("cc", "sess-1", "uuid-line-2");
  const c  = tailEventId("pi", "sess-1", "uuid-line-1");
  expect(a1).toBe(a2);
  expect(new Set([a1, b, c]).size).toBe(3);
  const env = EnvelopeSchema.safeParse({ event_id: a1, source: "cc", session_id: "s", ts: "2026-06-10T00:00:00Z", kind: "custom" });
  expect(env.success).toBe(true);
});

test("offset ids include the file path (subagent files share session_id)", () => {
  const main = tailOffsetEventId("cc", "sess-1", "C:/x/sess-1.jsonl", 1234);
  const agent = tailOffsetEventId("cc", "sess-1", "C:/x/sess-1/subagents/agent-a.jsonl", 1234);
  expect(main).not.toBe(agent);
  expect(tailOffsetEventId("cc", "sess-1", "C:/x/sess-1.jsonl", 1234)).toBe(main);
});

test("contentEventId: stable on same parts, changes with any part", () => {
  const a = contentEventId("cc", "s", ["task", "1", "in_progress", "Subject"]);
  expect(contentEventId("cc", "s", ["task", "1", "in_progress", "Subject"])).toBe(a);
  expect(contentEventId("cc", "s", ["task", "1", "completed", "Subject"])).not.toBe(a);
});
```

NOTE on the first assertion: compute the expected literal by running the implementation once and pinning the output — the regex is the real contract; the literal pins accidental drift. If your shaping differs byte-for-byte, update the literal, keep the regex.

- [ ] **Step 2: Run to verify failure** — `bun test test/tail-ids.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement** (`src/tail/ids.ts`):

```ts
import { createHash } from "node:crypto";

const sha1hex = (s: string): string => createHash("sha1").update(s, "utf8").digest("hex");

/** First 32 nibbles → 8-4-4-4-12; version nibble forced '4', variant nibble 'a'.
 *  Deterministic; survives zod's uuid() (verified) and any future RFC-nibble tightening. */
export function uuidShape(hex32: string): string {
  const h = hex32.slice(0, 32);
  const body = h.slice(0, 12) + "4" + h.slice(12, 15) + "a" + h.slice(15, 31);
  return `${body.slice(0, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}-${body.slice(16, 20)}-${body.slice(20, 32)}`;
}

/** §5.3: id for a line carrying its own uuid (CC line.uuid / PI entry id). */
export function tailEventId(source: string, sessionId: string, lineUuid: string): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|${lineUuid}`));
}

/** §5.3 offset id for uuid-less line types. DEVIATION from the §5.3 letter: the digest
 *  includes the file path — CC subagent files share session_id with the main transcript,
 *  so the letter's (source∥session∥offset) collides across files. FLAG → Appendix B. */
export function tailOffsetEventId(source: string, sessionId: string, filePath: string, byteOffset: number): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|off:${filePath}:${byteOffset}`));
}

/** Content-derived id for whole-file JSON artifacts (registry/tasks/meta): same content
 *  → same id → re-ingest is a no-op; a state change mints a new id. */
export function contentEventId(source: string, sessionId: string, parts: readonly string[]): string {
  return uuidShape(sha1hex(`${source}|${sessionId}|${parts.join("|")}`));
}
```

Then run the test once, pin the `uuidShape` literal in the first assertion to the actual output, and re-run.

- [ ] **Step 4: Verify** — `bun test test/tail-ids.test.ts` → PASS; `bun run typecheck` → clean.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(capture): deterministic uuid-shaped tail event ids (§5.3, B9)"`

FLAG (report): offset-id formula includes file path (collision fix); uuid-shaping of sha1 (zod event_id constraint) — both Appendix B candidates.

---
### Task 2: parsers/identity.ts + parsers/cc.ts — CC transcript lines → envelope drafts (§4.2a, §4.4 ★)

Pure: parsed JSON line + `FileIdentity` → drafts. The tailer (Task 8) owns fs. Drafts are `Record<string, unknown>` envelope-SHAPED objects; the pipeline's `EnvelopeSchema` is the validator — parsers never call Zod themselves (single validation point, §2).

**Files:** Create `src/parsers/identity.ts`, `src/parsers/cc.ts`, `test/parsers-cc.test.ts`

- [ ] **Step 1: identity.ts**

```ts
/** §4.2a: canonical project identity = normalized full cwd; source_app is display-only. */
export function normalizeCwd(cwd: string): string {
  let s = cwd.replace(/\\/g, "/");
  if (/^[A-Za-z]:/.test(s)) s = s[0]!.toLowerCase() + s.slice(1);
  if (s.length > 3) s = s.replace(/\/+$/, "");
  return s;
}

export function leafDir(cwd: string): string {
  const parts = cwd.split(/[/\\]+/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

/** Resolved by the tailer from the file path (+ sibling meta.json for subagents). */
export interface FileIdentity {
  /** Canonical session id. Subagent files: the PARENT session id (from path, §4.2a). */
  sessionId: string;
  filePath: string;
  /** Set for subagent transcript files; line.sessionId mismatches are EXPECTED there. */
  agentId: string | null;
  parentAgentId: string | null;
  isSubagent: boolean;
}

export interface ParseCounters {
  malformed: number;          // parser_malformed_lines
  unmapped: number;           // parser_unmapped_lines (genuinely unknown type strings)
  identityMismatch: number;   // parser_identity_mismatch (§4.2a cross-check)
}

export const newCounters = (): ParseCounters => ({ malformed: 0, unmapped: 0, identityMismatch: 0 });
```

- [ ] **Step 2: Failing test** (`test/parsers-cc.test.ts`) — drives on the VENDORED fixtures:

```ts
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCcLine, CC_LINE_KIND_MAP } from "../src/parsers/cc";
import { newCounters, type FileIdentity } from "../src/parsers/identity";
import { tailEventId } from "../src/tail/ids";
import { EnvelopeSchema } from "../src/types";
import { natKeyOf } from "../src/election";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");
const lines = readFileSync(join(FIX, "cc-transcript.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const byType = (t: string) => lines.find((l) => l.type === t)!;
const sid = byType("assistant").sessionId as string;
const ident: FileIdentity = { sessionId: sid, filePath: "C:/fx/main.jsonl", agentId: null, parentAgentId: null, isSubagent: false };

test("assistant line → assistant_message draft with usage hoist + keyed payload", () => {
  const c = newCounters();
  const drafts = parseCcLine(byType("assistant"), ident, 0, c);
  const main = drafts.find((d) => d.kind === "assistant_message")!;
  const env = EnvelopeSchema.parse(main);
  expect(env.event_id).toBe(tailEventId("cc", sid, byType("assistant").uuid));
  expect(env.source).toBe("cc");
  expect(env.ingest_path).toBe("tail");
  expect(env.seq).toBeNull();
  const u = byType("assistant").message.usage;
  expect(env.usage.input).toBe(u.input_tokens);
  expect(env.usage.output).toBe(u.output_tokens);
  expect(env.usage.cache_read).toBe(u.cache_read_input_tokens);
  expect(env.usage.cache_write).toBe(u.cache_creation_input_tokens);
  expect(env.model).toBe(byType("assistant").message.model);
  expect(env.provider).toBe("anthropic");
  expect(natKeyOf(env)).not.toBeNull();              // payload.message.id reachable (B1/B2)
  expect((env.payload as any).message.id).toBe(byType("assistant").message.id);
});

test("assistant tool_use blocks → tool_start drafts paired by call_id", () => {
  const withTool = lines.find((l) => l.type === "assistant" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_use"))!;
  const drafts = parseCcLine(withTool, ident, 0, newCounters());
  const block = withTool.message.content.find((b: any) => b.type === "tool_use");
  const ts = drafts.find((d) => d.kind === "tool_start")!;
  expect((ts.payload as any).call_id).toBe(block.id);
  expect(ts.name).toBe(block.name);
  expect(ts.event_id).toBe(tailEventId("cc", sid, `${withTool.uuid}:tu:${block.id}`));
});

test("user line → user_prompt; tool_result blocks → tool_end with status", () => {
  const user = byType("user");
  const drafts = parseCcLine(user, ident, 0, newCounters());
  if (user.isMeta === true) expect(drafts.find((d) => d.kind === "user_prompt")).toBeUndefined();
  else expect(drafts.find((d) => d.kind === "user_prompt")).toBeDefined();
  const withResult = lines.find((l) => l.type === "user" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_result"));
  if (withResult) {
    const d2 = parseCcLine(withResult, ident, 0, newCounters());
    const te = d2.find((d) => d.kind === "tool_end")!;
    const blk = withResult.message.content.find((b: any) => b.type === "tool_result");
    expect((te.payload as any).call_id).toBe(blk.tool_use_id);
    expect((te.payload as any).status).toBe(blk.is_error ? "error" : "ok");
  }
});

test("uuid-less known types map per CC_LINE_KIND_MAP with offset ids", () => {
  for (const t of ["ai-title", "mode", "permission-mode", "last-prompt", "queue-operation", "file-history-snapshot"] as const) {
    const line = lines.find((l) => l.type === t);
    if (!line) continue;
    const d = parseCcLine(line, ident, 4242, newCounters());
    expect(d.length).toBe(1);
    expect(d[0]!.kind).toBe(CC_LINE_KIND_MAP[t]);
    expect(d[0]!.name).toBe(t);
    expect(typeof d[0]!.event_id).toBe("string");
  }
});

test("identity mismatch: line sessionId wins, counter bumps — EXCEPT subagent files", () => {
  const c = newCounters();
  const wrongIdent = { ...ident, sessionId: "totally-other" };
  const d = parseCcLine(byType("assistant"), wrongIdent, 0, c);
  expect(d[0]!.session_id).toBe(sid);               // line field wins (§4.2a)
  expect(c.identityMismatch).toBe(1);
  const c2 = newCounters();
  const sub: FileIdentity = { sessionId: "parent-sess", filePath: "C:/fx/a.jsonl", agentId: "agent-a1", parentAgentId: null, isSubagent: true };
  const d2 = parseCcLine(byType("assistant"), sub, 0, c2);
  expect(d2[0]!.session_id).toBe("parent-sess");    // path identity wins for subagents (§4.2a)
  expect(d2[0]!.agent_id).toBe("agent-a1");
  expect(c2.identityMismatch).toBe(0);
});

test("unknown type → custom + unmapped counter; malformed non-object → null + malformed counter", () => {
  const c = newCounters();
  const d = parseCcLine({ type: "brand-new-thing", sessionId: sid }, ident, 0, c);
  expect(d[0]!.kind).toBe("custom");
  expect(c.unmapped).toBe(1);
  expect(parseCcLine(42 as any, ident, 0, c)).toEqual([]);
  expect(c.malformed).toBe(1);
});
```

- [ ] **Step 3: Run to verify failure** — `bun test test/parsers-cc.test.ts` → FAIL.

- [ ] **Step 4: Implement** (`src/parsers/cc.ts`):

```ts
import { tailEventId, tailOffsetEventId } from "../tail/ids";
import { leafDir, type FileIdentity, type ParseCounters } from "./identity";

/** §4.4 CC-tail column. Known-but-uninteresting types map to custom DELIBERATELY
 *  (they are not "unmapped"); genuinely unknown type strings also map to custom
 *  but bump the unmapped counter. `model` kept for forward-compat (§4.4 "mode/model line"). */
export const CC_LINE_KIND_MAP: Record<string, string> = {
  user: "user_prompt",
  assistant: "assistant_message",
  "ai-title": "custom",
  mode: "custom",
  "permission-mode": "custom",
  "last-prompt": "custom",
  "queue-operation": "custom",
  "file-history-snapshot": "custom",
  attachment: "custom",
  system: "custom",
  summary: "custom",
  model: "model_change",
};

type Draft = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function base(line: any, ident: FileIdentity, c: ParseCounters): Record<string, unknown> {
  // §4.2a: subagent files take identity from the path; main files cross-check line vs path.
  let sessionId = ident.sessionId;
  const lineSid = str(line.sessionId);
  if (!ident.isSubagent && lineSid !== "" && lineSid !== ident.sessionId) {
    c.identityMismatch++;
    sessionId = lineSid; // line's field wins (§4.2a)
  }
  const cwd = str(line.cwd);
  return {
    source: "cc",
    session_id: sessionId,
    agent_id: ident.agentId,
    parent_agent_id: ident.parentAgentId,
    seq: null,
    cwd,
    source_app: leafDir(cwd),
    ingest_path: "tail",
    ts: str(line.timestamp) || new Date(0).toISOString(), // uuid-less types lack timestamps; tailer overrides with file mtime
  };
}

/** One parsed JSON line → 0..n envelope drafts. Never throws. */
export function parseCcLine(line: unknown, ident: FileIdentity, byteOffset: number, c: ParseCounters): Draft[] {
  if (line === null || typeof line !== "object" || Array.isArray(line)) { c.malformed++; return []; }
  const l = line as any;
  const type = str(l.type);
  if (type === "") { c.malformed++; return []; }
  if (!Object.hasOwn(CC_LINE_KIND_MAP, type)) {
    c.unmapped++;
    const b = base(l, ident, c);
    return [{ ...b, kind: "custom", name: type, event_id: idFor(l, ident, byteOffset), payload: { ...l } }];
  }
  const b = base(l, ident, c);
  const out: Draft[] = [];

  if (type === "assistant") {
    const m = l.message ?? {};
    const u = m.usage ?? {};
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    out.push({
      ...b,
      kind: l.isApiErrorMessage === true ? "error" : "assistant_message",
      name: "",
      event_id: tailEventId("cc", b.session_id as string, str(l.uuid)),
      model: str(m.model) || null,
      provider: "anthropic",
      usage: { input: n(u.input_tokens), output: n(u.output_tokens), cache_read: n(u.cache_read_input_tokens), cache_write: n(u.cache_creation_input_tokens), cost_usd: null, cost_source: null },
      payload: { ...l }, // full line: payload.message.id is the natKey carrier (B1) — caps applied at ingest (§11.3)
    });
    for (const blk of Array.isArray(m.content) ? m.content : []) {
      if (blk?.type === "tool_use" && typeof blk.id === "string") {
        out.push({ ...b, kind: "tool_start", name: str(blk.name), event_id: tailEventId("cc", b.session_id as string, `${str(l.uuid)}:tu:${blk.id}`), payload: { call_id: blk.id, tool_name: str(blk.name), tool_input: blk.input ?? null, uuid: l.uuid } });
      }
    }
    return out;
  }

  if (type === "user") {
    const m = l.message ?? {};
    const blocks = Array.isArray(m.content) ? m.content : [];
    const toolResults = blocks.filter((x: any) => x?.type === "tool_result" && typeof x.tool_use_id === "string");
    for (const blk of toolResults) {
      out.push({ ...b, kind: "tool_end", name: "", event_id: tailEventId("cc", b.session_id as string, `${str(l.uuid)}:tr:${blk.tool_use_id}`), payload: { call_id: blk.tool_use_id, status: blk.is_error === true ? "error" : "ok", uuid: l.uuid } });
    }
    // FLAG: isMeta lines are injected context, not human prompts → skipped as user_prompt
    // (kept only if they carry tool_results above). Interpretation; report → Appendix B.
    if (l.isMeta !== true && toolResults.length === 0) {
      out.push({ ...b, kind: "user_prompt", name: "", event_id: tailEventId("cc", b.session_id as string, str(l.uuid)), payload: { ...l } });
    }
    return out;
  }

  // Remaining mapped types: single draft; uuid-bearing lines (attachment/system) use line uuid,
  // uuid-less use offset ids (tracked in tail_rows by the tailer for reread invalidation).
  out.push({ ...b, kind: CC_LINE_KIND_MAP[type]!, name: type, event_id: idFor(l, ident, byteOffset), payload: { ...l } });
  return out;
}

function idFor(l: any, ident: FileIdentity, byteOffset: number): string {
  const sid = str(l.sessionId) || ident.sessionId;
  return typeof l.uuid === "string" && l.uuid !== ""
    ? tailEventId("cc", sid, l.uuid)
    : tailOffsetEventId("cc", sid, ident.filePath, byteOffset);
}

/** True when the line used an offset-derived id (caller records it in tail_rows). */
export function usedOffsetId(line: unknown): boolean {
  const l = line as any;
  return !(l && typeof l === "object" && typeof l.uuid === "string" && l.uuid !== "");
}
```

- [ ] **Step 5: Verify** — `bun test test/parsers-cc.test.ts` → PASS; full `bun test` + `bun run typecheck` green.

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat(capture): CC transcript parser (§4.2a identity, §4.4 mapping, B1 keyed payloads)"`

FLAGS (report): `isMeta` user lines skipped as prompts; `model_change` from CC tail only via a literal `model` line type (none observed on 2.1.170 — the §4.4 "mode/model" cell is otherwise custom); api-error assistant lines → kind `error` via `isApiErrorMessage`.

---

### Task 3: cc-registry / cc-tasks / cc-meta parsers (§3.4, §4.2a, B11 feeders)

**Files:** Create `src/parsers/cc-registry.ts`, `src/parsers/cc-tasks.ts`, `src/parsers/cc-meta.ts`, `test/parsers-cc-aux.test.ts`

- [ ] **Step 1: Failing test** (`test/parsers-cc-aux.test.ts`):

```ts
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRegistry } from "../src/parsers/cc-registry";
import { parseTaskFile } from "../src/parsers/cc-tasks";
import { parseAgentMeta } from "../src/parsers/cc-meta";
import { EnvelopeSchema } from "../src/types";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");
const read = (f: string) => readFileSync(join(FIX, f), "utf8");

test("registry → liveness record (epoch-ms fields, §3.4)", () => {
  const r = parseRegistry(read("cc-registry.json"))!;
  expect(r.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  expect(typeof r.pid).toBe("number");
  expect(typeof r.updatedAtMs).toBe("number");
  expect(r.updatedAtMs).toBeGreaterThan(1_700_000_000_000); // epoch ms, not seconds/ISO
  expect(r.cwd.length).toBeGreaterThan(0);
  expect(parseRegistry("{not json")).toBeNull();
  expect(parseRegistry(JSON.stringify({ pid: 1 }))).toBeNull(); // no sessionId → unusable
});

test("task file → task_update draft; content-derived id changes on status change", () => {
  const d1 = parseTaskFile(read("cc-task.json"), "sess-1", "2026-06-10T00:00:00.000Z")!;
  const env = EnvelopeSchema.parse(d1);
  expect(env.kind).toBe("task_update");
  expect((env.payload as any).task_id).toBeDefined();
  expect(env.name.length).toBeGreaterThan(0); // subject
  const obj = JSON.parse(read("cc-task.json"));
  obj.status = obj.status === "completed" ? "in_progress" : "completed";
  const d2 = parseTaskFile(JSON.stringify(obj), "sess-1", "2026-06-10T00:00:00.000Z")!;
  expect(d2.event_id).not.toBe(d1.event_id);
  expect(parseTaskFile("junk", "s", "2026-06-10T00:00:00.000Z")).toBeNull();
});

test("agent meta → agent_start draft linked to parent Task tool call (§4.2a)", () => {
  const d = parseAgentMeta(read("cc-agent-meta.json"), "parent-sess", "agent-a0581b8d9b5d2894e", "2026-06-10T00:00:00.000Z")!;
  const env = EnvelopeSchema.parse(d);
  expect(env.kind).toBe("agent_start");
  expect(env.session_id).toBe("parent-sess");
  expect(env.agent_id).toBe("agent-a0581b8d9b5d2894e");
  const p = env.payload as any;
  expect(p.agent_type).toBe("general-purpose");
  expect(p.call_id).toMatch(/^toolu_/); // joins the agent to the parent's Task tool_use
  expect(typeof p.description).toBe("string");
});
```

- [ ] **Step 2: Run to verify failure**, then implement the three modules:

`src/parsers/cc-registry.ts` — NOT an event producer (§4.4 has no registry kind); liveness + identity only:

```ts
export interface RegistryRecord {
  pid: number;
  sessionId: string;
  cwd: string;
  version: string;
  status: string;
  startedAtMs: number | null;
  updatedAtMs: number;
}

/** sessions/<pid>.json is rewritten wholesale; parse defensively, null on anything unusable. */
export function parseRegistry(text: string): RegistryRecord | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object") return null;
  if (typeof o.sessionId !== "string" || o.sessionId === "") return null;
  if (typeof o.pid !== "number") return null;
  const ms = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const updated = ms(o.updatedAt);
  if (updated === null) return null;
  return {
    pid: o.pid, sessionId: o.sessionId,
    cwd: typeof o.cwd === "string" ? o.cwd : "",
    version: typeof o.version === "string" ? o.version : "",
    status: typeof o.status === "string" ? o.status : "",
    startedAtMs: ms(o.startedAt), updatedAtMs: updated,
  };
}
```

`src/parsers/cc-tasks.ts`:

```ts
import { contentEventId } from "../tail/ids";

/** tasks/<sessionId>/<n>.json → task_update draft. Content-derived id: same state re-read
 *  is an INSERT OR IGNORE no-op; any change mints a new event. mtimeIso = file mtime (the
 *  file carries no timestamps). Returns null on junk (.lock files, partial writes). */
export function parseTaskFile(text: string, sessionId: string, mtimeIso: string): Record<string, unknown> | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object" || typeof o.id !== "string" && typeof o.id !== "number") return null;
  const id = String(o.id);
  const subject = typeof o.subject === "string" ? o.subject : "";
  const status = typeof o.status === "string" ? o.status : "";
  return {
    source: "cc", session_id: sessionId, kind: "task_update", name: subject,
    event_id: contentEventId("cc", sessionId, ["task", id, status, subject]),
    ts: mtimeIso, ingest_path: "tail", seq: null,
    payload: { task_id: id, subject, status, description: typeof o.description === "string" ? o.description : undefined, activeForm: typeof o.activeForm === "string" ? o.activeForm : undefined },
  };
}
```

`src/parsers/cc-meta.ts`:

```ts
import { contentEventId } from "../tail/ids";

/** subagents/agent-<id>.meta.json → agent_start draft. Parent session = the PATH (§4.2a);
 *  meta carries {agentType, description, toolUseId} and NO end marker (verified 2.1.170) —
 *  agent_end stays push-only for CC tail. FLAG: §4.4's "meta end" cell has no file
 *  representation; report → Appendix B. */
export function parseAgentMeta(text: string, parentSessionId: string, agentId: string, mtimeIso: string): Record<string, unknown> | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object") return null;
  return {
    source: "cc", session_id: parentSessionId, agent_id: agentId, kind: "agent_start",
    name: typeof o.description === "string" ? o.description : agentId,
    event_id: contentEventId("cc", parentSessionId, ["agent-meta", agentId]),
    ts: mtimeIso, ingest_path: "tail", seq: null,
    payload: { agent_id: agentId, agent_type: typeof o.agentType === "string" ? o.agentType : "", description: typeof o.description === "string" ? o.description : "", call_id: typeof o.toolUseId === "string" ? o.toolUseId : null },
  };
}
```

- [ ] **Step 3: Verify** — `bun test test/parsers-cc-aux.test.ts` → PASS; suite + typecheck green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): registry/tasks/agent-meta parsers (§3.4, §4.2a)"`

---

### Task 4: parsers/pi.ts — PI v3 lines → drafts with the B2 responseId hoist (★ money-critical)

`natKeyOf` for PI reads `payload.responseId → payload.message.id → payload.id` (election.ts:14). In v3 files `responseId` lives at `message.responseId` and `message` has NO `id` — **without a top-level hoist the tail row keys on the 8-hex entry id while the push row keys on responseId → keys split → money double-elects.** This task's convergence test is the B2 pin.

**Files:** Create `src/parsers/pi.ts`, `test/parsers-pi.test.ts`

- [ ] **Step 1: Failing test** (`test/parsers-pi.test.ts`):

```ts
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePiLine, PI_LINE_KIND_MAP } from "../src/parsers/pi";
import { newCounters } from "../src/parsers/identity";
import { EnvelopeSchema } from "../src/types";
import { natKeyOf } from "../src/election";
import { tailEventId } from "../src/tail/ids";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");
const lines = readFileSync(join(FIX, "pi-session.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const header = lines.find((l) => l.type === "session")!;
const sid = header.id as string;
const assistant = lines.find((l) => l.type === "message" && l.message?.role === "assistant")!;
const ident = { sessionId: sid, filePath: "C:/fx/pi.jsonl", agentId: null, parentAgentId: null, isSubagent: false };

test("header → session_start carrying canonical id + cwd (§4.2a)", () => {
  const d = parsePiLine(header, ident, newCounters());
  const env = EnvelopeSchema.parse(d[0]);
  expect(env.kind).toBe("session_start");
  expect(env.session_id).toBe(sid);
  expect(env.cwd).toBe(header.cwd);
});

test("assistant → assistant_message: usage map, reported cost, responseId HOIST (B2 ★)", () => {
  const d = parsePiLine(assistant, ident, newCounters());
  const env = EnvelopeSchema.parse(d.find((x) => x.kind === "assistant_message"));
  const u = assistant.message.usage;
  expect(env.usage.input).toBe(u.input);
  expect(env.usage.cache_read).toBe(u.cacheRead);
  expect(env.usage.cache_write).toBe(u.cacheWrite);
  expect(env.usage.cost_usd).toBe(u.cost.total);
  expect(env.usage.cost_source).toBe("reported");
  expect(env.model).toBe(assistant.message.model);
  expect(env.provider).toBe(assistant.message.provider);
  expect((env.payload as any).responseId).toBe(assistant.message.responseId); // THE hoist
  expect(env.event_id).toBe(tailEventId("pi", sid, assistant.id));
});

test("B2 convergence: tail draft and a simulated ext push envelope share natKey", () => {
  const tailEnv = EnvelopeSchema.parse(parsePiLine(assistant, ident, newCounters()).find((x) => x.kind === "assistant_message"));
  const extEnv = EnvelopeSchema.parse({
    source: "pi", session_id: sid, kind: "assistant_message", seq: 7, ingest_path: "ext",
    ts: assistant.timestamp, payload: { responseId: assistant.message.responseId, model: assistant.message.model },
    usage: { input: 1, output: 1, cache_read: 0, cache_write: 0, cost_usd: 0.001, cost_source: "reported" },
  });
  expect(natKeyOf(tailEnv)).toBe(natKeyOf(extEnv));
  expect(natKeyOf(tailEnv)).not.toBeNull();
});

test("toolResult → tool_end (call_id = toolCallId, isError → status)", () => {
  const tr = lines.find((l) => l.type === "message" && l.message?.role === "toolResult")!;
  const env = EnvelopeSchema.parse(parsePiLine(tr, ident, newCounters())[0]);
  expect(env.kind).toBe("tool_end");
  expect((env.payload as any).call_id).toBe(tr.message.toolCallId);
  expect((env.payload as any).status).toBe(tr.message.isError ? "error" : "ok");
  expect(env.name).toBe(tr.message.toolName ?? "");
});

test("assistant toolCall blocks → tool_start drafts", () => {
  const withTc = lines.find((l) => l.type === "message" && l.message?.role === "assistant" && Array.isArray(l.message.content) && l.message.content.some((b: any) => b.type === "toolCall"));
  if (!withTc) return; // fixture may lack one; exhaustiveness test (Task 14) still pins the mapping
  const blk = withTc.message.content.find((b: any) => b.type === "toolCall");
  const ts = parsePiLine(withTc, ident, newCounters()).find((x) => x.kind === "tool_start")!;
  expect((ts.payload as any).call_id).toBe(blk.id);
  expect(ts.name).toBe(blk.name);
});

test("model_change + thinking_level_change + unknowns", () => {
  const mc = lines.find((l) => l.type === "model_change")!;
  const env = EnvelopeSchema.parse(parsePiLine(mc, ident, newCounters())[0]);
  expect(env.kind).toBe("model_change");
  expect(env.model).toBe(mc.modelId);
  const c = newCounters();
  const un = parsePiLine({ type: "wild-new-type", id: "zz" }, ident, c);
  expect(un[0]!.kind).toBe("custom");
  expect(c.unmapped).toBe(1);
});
```

- [ ] **Step 2: Run to verify failure**, then implement (`src/parsers/pi.ts`):

```ts
import { tailEventId, contentEventId } from "../tail/ids";
import { leafDir, type FileIdentity, type ParseCounters } from "./identity";

/** §4.4 PI-tail column. branchSummary/compactionSummary/custom/bashExecution are
 *  K9-speculative (none observed on this machine, PI 0.78.1) — mapped, never dropped. */
export const PI_LINE_KIND_MAP: Record<string, string> = {
  session: "session_start",
  model_change: "model_change",
  thinking_level_change: "custom",
  "message:user": "user_prompt",
  "message:assistant": "assistant_message",
  "message:toolResult": "tool_end",
  "message:custom": "custom",
  "message:branchSummary": "branch_nav",
  "message:compactionSummary": "compaction",
  "message:bashExecution": "custom",
};

type Draft = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parsePiLine(line: unknown, ident: FileIdentity, c: ParseCounters): Draft[] {
  if (line === null || typeof line !== "object" || Array.isArray(line)) { c.malformed++; return []; }
  const l = line as any;
  const type = str(l.type);
  if (type === "") { c.malformed++; return []; }
  const key = type === "message" ? `message:${str(l.message?.role) || "custom"}` : type;
  const sid = ident.sessionId;
  const b: Draft = {
    source: "pi", session_id: sid, agent_id: l.agentId ?? ident.agentId ?? null,
    parent_agent_id: l.parentAgentId ?? ident.parentAgentId ?? null,
    seq: null, ingest_path: "tail", ts: str(l.timestamp) || str(l.message?.timestamp) || new Date(0).toISOString(),
    cwd: "", source_app: "",
  };
  const eid = typeof l.id === "string" && l.id !== "" ? tailEventId("pi", sid, l.id) : contentEventId("pi", sid, [key, str(l.timestamp)]);

  if (!Object.hasOwn(PI_LINE_KIND_MAP, key)) {
    c.unmapped++;
    return [{ ...b, kind: "custom", name: key, event_id: eid, payload: { ...l } }];
  }

  if (key === "session") {
    const cwd = str(l.cwd);
    return [{ ...b, kind: "session_start", name: "session", cwd, source_app: leafDir(cwd), event_id: contentEventId("pi", sid, ["session-header"]), payload: { ...l } }];
  }

  if (key === "message:assistant") {
    const m = l.message ?? {};
    const u = m.usage ?? {};
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const cost = u.cost && typeof u.cost === "object" && typeof u.cost.total === "number" ? u.cost.total : null;
    const out: Draft[] = [{
      ...b, kind: "assistant_message", name: "",
      event_id: tailEventId("pi", sid, str(l.id)),
      model: str(m.model) || null, provider: str(m.provider) || null,
      usage: { input: n(u.input), output: n(u.output), cache_read: n(u.cacheRead), cache_write: n(u.cacheWrite), cost_usd: cost, cost_source: cost !== null ? "reported" : null },
      // B2 ★: hoist message.responseId to payload top level so natKeyOf(tail) === natKeyOf(push).
      payload: { ...l, ...(typeof m.responseId === "string" || typeof m.responseId === "number" ? { responseId: m.responseId } : {}) },
    }];
    for (const blk of Array.isArray(m.content) ? m.content : []) {
      if (blk?.type === "toolCall" && typeof blk.id === "string") {
        out.push({ ...b, kind: "tool_start", name: str(blk.name), event_id: tailEventId("pi", sid, `${str(l.id)}:tc:${blk.id}`), payload: { call_id: blk.id, tool_name: str(blk.name), arguments: blk.arguments ?? null } });
      }
    }
    return out;
  }

  if (key === "message:toolResult") {
    const m = l.message ?? {};
    return [{ ...b, kind: "tool_end", name: str(m.toolName), event_id: eid, payload: { ...l, call_id: str(m.toolCallId), status: m.isError === true ? "error" : "ok" } }];
  }

  if (key === "model_change") {
    return [{ ...b, kind: "model_change", name: str(l.modelId), event_id: eid, model: str(l.modelId) || null, provider: str(l.provider) || null, payload: { ...l } }];
  }

  return [{ ...b, kind: PI_LINE_KIND_MAP[key]!, name: key, event_id: eid, payload: { ...l } }];
}
```

NOTE: PI v3 entries ALL carry a short `id` — offset ids are never needed on the PI side (verified across 351 files). PI tail rows therefore never enter `tail_rows`.

- [ ] **Step 3: Verify** — `bun test test/parsers-pi.test.ts` → PASS; suite + typecheck green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): PI v3 parser with B2 responseId hoist + reported cost"`

---
### Task 5: maintain.ts — agents/tasks/title/git_branch maintenance (B11 ★)

Core never writes `agents`/`tasks` (B11) and never sets `sessions.title`/`git_branch`/`transcript_path` (the §4.2a carriers). Data source = already-committed event rows; wire-point = the writer's `onFlush` (Task 15). Pure-ish: takes db + rowids.

**Files:** Create `src/maintain.ts`, `test/maintain.test.ts`

- [ ] **Step 1: Failing test** (`test/maintain.test.ts`):

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";
import { maintainFromRows } from "../src/maintain";

const env = (over: Record<string, unknown>) => EnvelopeSchema.parse({
  source: "cc", session_id: "s1", ts: "2026-06-10T01:00:00.000Z", kind: "custom", ...over,
});

function insert(db: any, e: any): number {
  let rowid: number | null = null;
  db.raw.transaction(() => { rowid = ingestWithElection(db, e); })();
  return rowid!;
}

test("agent lifecycle: start → running, stop → done; current_tool tracks tool_start/end", () => {
  const db = tmpDb();
  const ids = [
    insert(db, env({ kind: "agent_start", agent_id: "a1", name: "review Task 5", payload: { agent_type: "general-purpose", call_id: "toolu_1" } })),
    insert(db, env({ kind: "tool_start", agent_id: "a1", name: "Read", payload: { call_id: "t1" } })),
  ];
  maintainFromRows(db, ids);
  let row = db.raw.query("SELECT * FROM agents WHERE agent_id='a1' AND session_id='s1'").get() as any;
  expect(row.status).toBe("running");
  expect(row.type).toBe("general-purpose");
  expect(row.current_tool).toBe("Read");
  const more = [
    insert(db, env({ kind: "tool_end", agent_id: "a1", payload: { call_id: "t1", status: "ok" } })),
    insert(db, env({ kind: "subagent_stop", agent_id: "a1", ts: "2026-06-10T01:05:00.000Z" })),
  ];
  maintainFromRows(db, more);
  row = db.raw.query("SELECT * FROM agents WHERE agent_id='a1'").get() as any;
  expect(row.status).toBe("done");
  expect(row.current_tool).toBeNull();
  expect(row.ended_at).toBe("2026-06-10T01:05:00.000Z");
});

test("task_update upserts tasks; later status wins", () => {
  const db = tmpDb();
  maintainFromRows(db, [insert(db, env({ kind: "task_update", name: "Write Plan 2", payload: { task_id: "1", subject: "Write Plan 2", status: "in_progress" } }))]);
  maintainFromRows(db, [insert(db, env({ kind: "task_update", name: "Write Plan 2", payload: { task_id: "1", subject: "Write Plan 2", status: "completed" } }))]);
  const rows = db.raw.query("SELECT * FROM tasks WHERE session_id='s1'").all() as any[];
  expect(rows.length).toBe(1);
  expect(rows[0].status).toBe("completed");
});

test("ai-title custom → sessions.title; gitBranch payload → sessions.git_branch", () => {
  const db = tmpDb();
  db.raw.run("INSERT INTO sessions (session_id, session_version) VALUES ('s1', 0)");
  maintainFromRows(db, [
    insert(db, env({ kind: "custom", name: "ai-title", payload: { aiTitle: "ARGUS capture build" } })),
    insert(db, env({ kind: "assistant_message", payload: { gitBranch: "main", message: { id: "msg_x" } } })),
  ]);
  const s = db.raw.query("SELECT title, git_branch FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.title).toBe("ARGUS capture build");
  expect(s.git_branch).toBe("main");
});

test("agent totals recompute from elected rows only", () => {
  const db = tmpDb();
  const ids = [
    insert(db, env({ kind: "agent_start", agent_id: "a1" })),
    insert(db, env({ kind: "assistant_message", agent_id: "a1", payload: { message: { id: "m1" } }, usage: { input: 100, output: 50, cache_read: 0, cache_write: 0, cost_usd: 0.01, cost_source: "computed" } })),
  ];
  maintainFromRows(db, ids);
  const row = db.raw.query("SELECT tok_total, cost_usd FROM agents WHERE agent_id='a1'").get() as any;
  expect(row.tok_total).toBe(150);
  expect(row.cost_usd).toBeCloseTo(0.01, 6);
});
```

- [ ] **Step 2: Run to verify failure**, then implement (`src/maintain.ts`):

```ts
import type { ArgusDb } from "./db";

const AGENT_START = new Set(["agent_start", "subagent_start"]);
const AGENT_END = new Set(["agent_end", "subagent_stop"]);

/** B11: derive agents/tasks/session-identity columns from committed rows. Runs inside
 *  onFlush AFTER commit; one transaction here. Chunked IN-lists (≤500). Idempotent —
 *  replays converge because every write is an upsert keyed on natural identity. */
export function maintainFromRows(db: ArgusDb, rowids: number[]): void {
  if (rowids.length === 0) return;
  for (let i = 0; i < rowids.length; i += 500) {
    const chunk = rowids.slice(i, i + 500);
    const rows = db.raw.query<any, any[]>(
      `SELECT id, kind, name, session_id, agent_id, parent_agent_id, ts, payload
       FROM events WHERE id IN (${chunk.map(() => "?").join(",")}) ORDER BY id`
    ).all(...chunk);
    db.raw.transaction(() => { for (const r of rows) apply(db, r); })();
  }
}

function apply(db: ArgusDb, r: any): void {
  const p = safeParse(r.payload);
  if (AGENT_START.has(r.kind) && r.agent_id) {
    db.raw.run(
      `INSERT INTO agents (agent_id, session_id, type, name, parent_agent_id, status, started_at)
       VALUES (?, ?, ?, ?, ?, 'running', ?)
       ON CONFLICT(agent_id, session_id) DO UPDATE SET
         type = COALESCE(NULLIF(excluded.type, ''), agents.type),
         name = COALESCE(NULLIF(excluded.name, ''), agents.name),
         parent_agent_id = COALESCE(excluded.parent_agent_id, agents.parent_agent_id),
         started_at = COALESCE(agents.started_at, excluded.started_at)`,
      [r.agent_id, r.session_id, str(p?.agent_type), r.name ?? "", r.parent_agent_id, r.ts]);
  } else if (AGENT_END.has(r.kind) && r.agent_id) {
    db.raw.run(`UPDATE agents SET status='done', ended_at=?, current_tool=NULL WHERE agent_id=? AND session_id=?`, [r.ts, r.agent_id, r.session_id]);
  } else if (r.kind === "tool_start" && r.agent_id) {
    db.raw.run(`UPDATE agents SET current_tool=? WHERE agent_id=? AND session_id=? AND status IS NOT 'done'`, [r.name ?? "", r.agent_id, r.session_id]);
  } else if (r.kind === "tool_end" && r.agent_id) {
    db.raw.run(`UPDATE agents SET current_tool=NULL WHERE agent_id=? AND session_id=?`, [r.agent_id, r.session_id]);
  } else if (r.kind === "task_update") {
    const taskId = str(p?.task_id) || str(p?.id);
    if (taskId !== "") {
      db.raw.run(
        `INSERT INTO tasks (session_id, task_id, subject, status, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id, task_id) DO UPDATE SET
           subject = COALESCE(NULLIF(excluded.subject, ''), tasks.subject),
           status = excluded.status, updated_at = excluded.updated_at`,
        [r.session_id, taskId, str(p?.subject) || (r.name ?? ""), str(p?.status), r.ts]);
    }
  } else if (r.kind === "custom" && r.name === "ai-title") {
    const t = str(p?.aiTitle);
    if (t !== "") db.raw.run(`UPDATE sessions SET title=? WHERE session_id=? AND title IS NOT ?`, [t, r.session_id, t]);
  }
  // §4.2a: any cc row whose payload carries gitBranch refreshes the session's branch.
  const branch = str(p?.gitBranch);
  if (branch !== "") db.raw.run(`UPDATE sessions SET git_branch=? WHERE session_id=? AND git_branch IS NOT ?`, [branch, r.session_id, branch]);
  // Agent money: recompute from elected rows for the touched agent (local scale, §6.3 style).
  if (r.agent_id) {
    db.raw.run(
      `UPDATE agents SET
         tok_total = (SELECT COALESCE(SUM(tok_in + tok_out + tok_cache_r + tok_cache_w), 0) FROM events WHERE agent_id=? AND session_id=? AND elected=1),
         cost_usd  = (SELECT COALESCE(SUM(cost_usd), 0) FROM events WHERE agent_id=? AND session_id=? AND elected=1)
       WHERE agent_id=? AND session_id=?`,
      [r.agent_id, r.session_id, r.agent_id, r.session_id, r.agent_id, r.session_id]);
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
function safeParse(s: string): any { try { return JSON.parse(s); } catch { return null; } }
```

NOTE: `title`/`git_branch` updates do NOT bump `session_version` (derive owns versions; its VersionKey doesn't include them). SSE clients see the new title on the next material session change or snapshot. Acceptable for v1 — note it in your completion message for the Plan 3 implementer.

- [ ] **Step 3: Verify** — `bun test test/maintain.test.ts` → PASS; suite green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): agents/tasks/title/branch maintenance from committed rows (B11)"`

---

### Task 6: liveness.ts + derive wiring — registry-fed pidFreshMs (B9 ★, §3.4, §6.1)

Core hardcodes `liveness: { pidFreshMs: null, … }` in `derive.ts buildView` (line ~130). This task injects a provider. **PROBE FIRST:** read `src/status.ts` for how `pidFreshMs` participates in `idle`/`done`/`unknown`, and what a ZERO-EVENT session does when `pidFreshMs` is fresh. B4 pinned "zero-event sessions resolve done" — that erratum was written under no-liveness. §6.1's letter says fresh-liveness + no activity ⇒ `idle`. If status.ts hard-codes done on zero events regardless of liveness, that is a DESIGN CONFLICT — flag it, then make the §6.1 letter win (fresh pid ⇒ idle, "starting/headless" §4.2a) and extend the §6.1 fixture set.

**Files:** Create `src/liveness.ts`, `test/liveness.test.ts`. Modify `src/derive.ts` (constructor + buildView, ~6 lines).

- [ ] **Step 1: Failing test** (`test/liveness.test.ts`):

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { Liveness } from "../src/liveness";
import { Derive } from "../src/derive";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

test("Liveness.pidFreshMs: age since feed; null when never fed", () => {
  const lv = new Liveness();
  expect(lv.pidFreshMs("s1", 10_000)).toBeNull();
  lv.feed("s1", 9_000);
  expect(lv.pidFreshMs("s1", 10_000)).toBe(1_000);
  lv.feed("s1", 9_500); // newest wins
  expect(lv.pidFreshMs("s1", 10_000)).toBe(500);
  lv.feed("s1", 8_000); // stale feed never regresses freshness
  expect(lv.pidFreshMs("s1", 10_000)).toBe(500);
});

test("derive with fresh pid liveness: quiet-but-alive session is idle, not done/unknown", () => {
  const db = tmpDb();
  const lv = new Liveness();
  const now = Date.parse("2026-06-10T12:00:00.000Z");
  const derive = new Derive(db, () => now, (sid) => lv.pidFreshMs(sid, now));
  db.raw.transaction(() => {
    ingestWithElection(db, EnvelopeSchema.parse({ source: "cc", session_id: "s1", kind: "user_prompt", ts: "2026-06-10T11:50:00.000Z" })); // 10 min silent
  })();
  lv.feed("s1", now - 2_000); // pid fresh 2s ago
  derive.onInsert(["s1"]);
  let s = db.raw.query("SELECT status FROM sessions WHERE session_id='s1'").get() as any;
  expect(s.status).toBe("idle");
  // stale pid (>10s, §6.1 stale-liveness rule) + >5min silence → done
  const derive2 = new Derive(db, () => now, (sid) => lv.pidFreshMs(sid, now + 60_000)); // pid now 62s stale → no liveness (§6.1)
  derive2.sweep();
  s = db.raw.query("SELECT status FROM sessions WHERE session_id='s1'").get() as any;
  expect(["done", "unknown"]).toContain(s.status); // pinned precisely after the status.ts probe — see Step 2 note
});
```

- [ ] **Step 2: Probe status.ts, then implement**

`src/liveness.ts`:

```ts
/** In-memory pid/registry liveness (B9). NOT persisted: a 10s-freshness signal is dead
 *  by the time a restarted server could reload it; the registry tailer re-feeds within
 *  one poll cycle anyway. */
export class Liveness {
  private newest = new Map<string, number>(); // session_id → max updatedAt epoch ms seen

  feed(sessionId: string, updatedAtMs: number): void {
    const cur = this.newest.get(sessionId);
    if (cur === undefined || updatedAtMs > cur) this.newest.set(sessionId, updatedAtMs);
  }

  /** Age in ms at nowMs, or null if never fed. Negative clock skew clamps to 0. */
  pidFreshMs(sessionId: string, nowMs: number): number | null {
    const t = this.newest.get(sessionId);
    return t === undefined ? null : Math.max(0, nowMs - t);
  }
}
```

`src/derive.ts` (surgical):
- Constructor: `constructor(private db: ArgusDb, private now: () => number, private pidFresh?: (sessionId: string) => number | null) {}`
- In `buildView`: `liveness: { pidFreshMs: this.pidFresh?.(sessionId) ?? null, heartbeatFreshMs },`

Then PIN the second test's final assertion to the actual §6.1 outcome you observed (done vs unknown at 60s-stale pid + 10min silence) and leave a one-line comment citing the status.ts predicate that decides it. If you found the zero-event conflict described above, fix status.ts under its own new fixture (`test/status.test.ts` add: "zero events + fresh pidFreshMs → idle") and FLAG it.

- [ ] **Step 3: Verify** — `bun test test/liveness.test.ts test/status.test.ts test/derive.test.ts` → PASS (no §6.1 regressions); full suite green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): registry liveness provider wired into derive (B9)"`

---

### Task 7: tail/state.ts + tail/reader.ts — incremental reads, identity, ghost bookkeeping (§3.3)

**Files:** Create `src/tail/state.ts`, `src/tail/reader.ts`, `test/tail-reader.test.ts`. Modify `src/db.ts` (ONE additive table in DDL_TABLES).

- [ ] **Step 1: Add `tail_rows` to db.ts DDL_TABLES** (after `tail_state`):

```sql
CREATE TABLE IF NOT EXISTS tail_rows (
  file_path TEXT,
  event_id  TEXT,
  PRIMARY KEY (file_path, event_id)
);
```

`CREATE TABLE IF NOT EXISTS` keeps migrate() idempotent for existing DBs (the additive policy, §5.1). FLAG: new bookkeeping table — §3.3's "offset ids are invalidated on whole-file reread" has no mechanical home in the design's schema (events carry no file_path); `tail_rows` tracks ONLY offset-derived ids (uuid-less CC lines — low volume; PI never needs it). Report → Appendix B.

- [ ] **Step 2: Failing test** (`test/tail-reader.test.ts`):

```ts
import { test, expect } from "bun:test";
import { writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDb, tmpDir } from "./helpers";
import { getTailState, putTailState, recordTailRow, invalidateFileRows } from "../src/tail/state";
import { readIncremental } from "../src/tail/reader";

test("incremental read: only new complete lines; partial trailing line held back", () => {
  const t = tmpDir();
  const f = join(t.path, "a.jsonl");
  writeFileSync(f, '{"a":1}\n{"a":2}\n{"a":3');           // 3rd line incomplete
  const r1 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 8 * 1024 * 1024);
  expect(r1.reread).toBe(false);
  expect(r1.lines.map((l) => l.text)).toEqual(['{"a":1}', '{"a":2}']);
  appendFileSync(f, '}\n{"a":4}\n');
  const r2 = readIncremental(f, { offset: r1.newOffset, headSha: r1.headSha, size: r1.newSize }, 8 * 1024 * 1024);
  expect(r2.lines.map((l) => l.text)).toEqual(['{"a":3}', '{"a":4}']);
  expect(r2.lines[0]!.byteOffset).toBe(r1.newOffset);     // offsets are absolute file positions
  t.dispose();
});

test("oversize line skipped + counted, never buffered; reading continues after it", () => {
  const t = tmpDir();
  const f = join(t.path, "big.jsonl");
  writeFileSync(f, '{"ok":1}\n' + '{"big":"' + "x".repeat(64) + '"}\n' + '{"ok":2}\n');
  const r = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 32); // 32-byte cap
  expect(r.lines.map((l) => l.text)).toEqual(['{"ok":1}', '{"ok":2}']);
  expect(r.oversize).toBe(1);
  t.dispose();
});

test("rewrite detection: shrink or head change → reread flag", () => {
  const t = tmpDir();
  const f = join(t.path, "r.jsonl");
  writeFileSync(f, '{"v":1}\n{"v":2}\n');
  const r1 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 1024);
  writeFileSync(f, '{"DIFFERENT":true}\n');               // wholesale rewrite, smaller
  const r2 = readIncremental(f, { offset: r1.newOffset, headSha: r1.headSha, size: r1.newSize }, 1024);
  expect(r2.reread).toBe(true);
  const r3 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 1024); // caller resets after invalidating
  expect(r3.lines.length).toBe(1);
  t.dispose();
});

test("tail_state roundtrip + ghost invalidation deletes only tracked rows", () => {
  const db = tmpDb();
  putTailState(db, "C:/x/a.jsonl", { byte_offset: 10, size: 20, mtime: 5, head_sha: "ab", watched: 1 });
  expect(getTailState(db, "C:/x/a.jsonl")!.byte_offset).toBe(10);
  db.raw.run(`INSERT INTO events (event_id, payload, elected) VALUES ('ghost-1', '{}', 1), ('keep-1', '{}', 1)`);
  recordTailRow(db, "C:/x/a.jsonl", "ghost-1");
  const n = invalidateFileRows(db, "C:/x/a.jsonl");
  expect(n).toBe(1);
  expect(db.raw.query("SELECT COUNT(*) c FROM events WHERE event_id='ghost-1'").get()).toEqual({ c: 0 });
  expect(db.raw.query("SELECT COUNT(*) c FROM events WHERE event_id='keep-1'").get()).toEqual({ c: 1 });
  expect(db.raw.query("SELECT COUNT(*) c FROM tail_rows").get()).toEqual({ c: 0 });
});
```

- [ ] **Step 3: Run to verify failure**, then implement.

`src/tail/state.ts`:

```ts
import type { ArgusDb } from "../db";

export interface TailStateRow { byte_offset: number; size: number; mtime: number; head_sha: string | null; watched: number }

export function getTailState(db: ArgusDb, path: string): TailStateRow | null {
  return db.raw.query<TailStateRow, [string]>(
    "SELECT byte_offset, size, mtime, head_sha, watched FROM tail_state WHERE path = ?").get(path) ?? null;
}

export function putTailState(db: ArgusDb, path: string, s: TailStateRow): void {
  db.raw.run(
    `INSERT INTO tail_state (path, byte_offset, size, mtime, head_sha, watched) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET byte_offset=excluded.byte_offset, size=excluded.size,
       mtime=excluded.mtime, head_sha=excluded.head_sha, watched=excluded.watched`,
    [path, s.byte_offset, s.size, s.mtime, s.head_sha, s.watched]);
}

export function setWatched(db: ArgusDb, path: string, watched: 0 | 1): void {
  db.raw.run("UPDATE tail_state SET watched=? WHERE path=?", [watched, path]);
}

/** Ghost bookkeeping (§3.3): offset-derived ids only. */
export function recordTailRow(db: ArgusDb, path: string, eventId: string): void {
  db.raw.run("INSERT OR IGNORE INTO tail_rows (file_path, event_id) VALUES (?, ?)", [path, eventId]);
}

/** Whole-file reread: delete the file's offset-derived rows (they were elect-self,
 *  unkeyed, money-irrelevant — §5.3) and clear bookkeeping. Returns rows deleted. */
export function invalidateFileRows(db: ArgusDb, path: string): number {
  let n = 0;
  db.raw.transaction(() => {
    n = db.raw.run("DELETE FROM events WHERE event_id IN (SELECT event_id FROM tail_rows WHERE file_path=?)", [path]).changes;
    db.raw.run("DELETE FROM tail_rows WHERE file_path=?", [path]);
  })();
  return n;
}
```

`src/tail/reader.ts`:

```ts
import { closeSync, openSync, readSync, fstatSync } from "node:fs";
import { createHash } from "node:crypto";

export interface ReadCursor { offset: number; headSha: string | null; size: number }
export interface ReadOut {
  lines: { text: string; byteOffset: number }[];
  newOffset: number; newSize: number; headSha: string | null;
  reread: boolean; oversize: number;
}

const sha256 = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** §3.3 incremental read. Never throws on fs races (file vanished → empty result).
 *  Identity check: size shrink OR first-1k sha mismatch → reread:true and NOTHING read —
 *  the caller invalidates (tail/state.invalidateFileRows) and calls again from offset 0.
 *  A line whose byte length exceeds maxLineBytes is skipped + counted (the offset still
 *  advances past it) — it is never accumulated in memory (we stream in 64k chunks and
 *  discard while in skip-mode). Partial trailing line (no \n) is NOT consumed. */
export function readIncremental(path: string, cur: ReadCursor, maxLineBytes: number): ReadOut {
  let fd: number;
  try { fd = openSync(path, "r"); } catch {
    return { lines: [], newOffset: cur.offset, newSize: cur.size, headSha: cur.headSha, reread: false, oversize: 0 };
  }
  try {
    const st = fstatSync(fd);
    const head = new Uint8Array(Math.min(1024, st.size));
    if (head.length > 0) readSync(fd, head, 0, head.length, 0);
    const headSha = head.length > 0 ? sha256(head) : null;
    if (cur.offset > 0 && (st.size < cur.size || (cur.headSha !== null && headSha !== cur.headSha))) {
      return { lines: [], newOffset: cur.offset, newSize: cur.size, headSha: cur.headSha, reread: true, oversize: 0 };
    }
    const lines: { text: string; byteOffset: number }[] = [];
    let oversize = 0;
    let pos = cur.offset;
    let lineStart = pos;
    let acc: Buffer[] = [];
    let accBytes = 0;
    let skipping = false;
    const chunk = Buffer.alloc(64 * 1024);
    while (pos < st.size) {
      const n = readSync(fd, chunk, 0, chunk.length, pos);
      if (n <= 0) break;
      let from = 0;
      for (let i = 0; i < n; i++) {
        if (chunk[i] !== 0x0a) continue;
        const segment = chunk.subarray(from, i);
        if (!skipping && accBytes + segment.length <= maxLineBytes) {
          acc.push(Buffer.from(segment));
          const text = Buffer.concat(acc).toString("utf8").replace(/\r$/, "");
          if (text.length > 0) lines.push({ text, byteOffset: lineStart });
        } else {
          oversize++;
        }
        acc = []; accBytes = 0; skipping = false;
        from = i + 1;
        lineStart = pos + i + 1;
      }
      const rest = chunk.subarray(from, n);
      if (accBytes + rest.length > maxLineBytes) { skipping = true; acc = []; accBytes = maxLineBytes + 1; }
      else if (!skipping && rest.length > 0) { acc.push(Buffer.from(rest)); accBytes += rest.length; }
      pos += n;
    }
    const consumed = lineStart; // up to (and incl.) the last \n
    return { lines, newOffset: consumed, newSize: st.size, headSha, reread: false, oversize };
  } finally { closeSync(fd); }
}
```

CAREFUL: the oversize counter counts a skipped line ONCE at its terminating newline (the test pins this). Probe with a scratch file before trusting the chunk-boundary logic — chunk-straddling lines and CRLF endings are the classic off-by-ones here.

- [ ] **Step 4: Verify** — `bun test test/tail-reader.test.ts test/db.test.ts` → PASS; suite green.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(capture): incremental tail reader + tail_state/tail_rows (§3.3)"`

---

### Task 8: tail/tailer.ts — discovery, admission, polling, pause/resume (§3.3, B9, B11 ★)

The orchestrator. Discovery sweep (our code, stat-only, bounds poll work per B11) decides the admitted set; chokidar (`usePolling:true, interval:400, binaryInterval:1200` — §3.3 correctness requirement on Docker bind mounts) watches EXACTLY the admitted files; change events route to parsers; drafts go through `stampCost` (cc usage rows, §7) then `pipeline.ingest` in ≤500-item chunks (B9); offsets advance ONLY over accepted items.

**Files:** Create `src/tail/tailer.ts`, `test/tailer.test.ts`

- [ ] **Step 1: Failing test** (`test/tailer.test.ts`) — end-to-end against a fake `~/.claude` + `~/.pi` built from fixtures:

```ts
import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDb, tmpDir } from "./helpers";
import { Tailer } from "../src/tail/tailer";
import { Liveness } from "../src/liveness";
import { Writer } from "../src/writer";
import { makePipeline } from "../src/pipeline";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");

function fakeHome(t: { path: string }) {
  const claude = join(t.path, "claude");
  const pi = join(t.path, "pi");
  const proj = join(claude, "projects", "E--Fake-Proj");
  mkdirSync(join(proj, "fa0f-sess", "subagents"), { recursive: true });
  mkdirSync(join(claude, "sessions"), { recursive: true });
  mkdirSync(join(claude, "tasks", "fa0f-sess"), { recursive: true });
  mkdirSync(join(pi, "sessions", "--E--fake--"), { recursive: true });
  // session id inside the fixture must match the filename stem → rename accordingly
  const ccLines = readFileSync(join(FIX, "cc-transcript.jsonl"), "utf8");
  const sid = JSON.parse(ccLines.split("\n").find((l) => l.includes('"sessionId"'))!).sessionId;
  writeFileSync(join(proj, `${sid}.jsonl`), ccLines);
  copyFileSync(join(FIX, "cc-task.json"), join(claude, "tasks", "fa0f-sess", "1.json"));
  writeFileSync(join(claude, "tasks", "fa0f-sess", ".lock"), "");
  copyFileSync(join(FIX, "pi-session.jsonl"), join(pi, "sessions", "--E--fake--", "2026-06-10T00-00-00-000Z_0199aaaa-bbbb-7000-8000-000000000001.jsonl"));
  const reg = JSON.parse(readFileSync(join(FIX, "cc-registry.json"), "utf8"));
  reg.sessionId = sid; reg.updatedAt = Date.now();
  writeFileSync(join(claude, "sessions", `${reg.pid}.json`), JSON.stringify(reg));
  return { claude, pi, sid, proj };
}

function makeStack(db: any) {
  const writer = new Writer(db, {});
  const pipeline = makePipeline(db, writer, { redactContent: false });
  return { writer, pipeline };
}

test("cold start ingests fixtures from all roots; re-run is a no-op (B9 determinism ★)", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, sid } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  const lv = new Liveness();
  const tailer = new Tailer({
    db, pipeline, liveness: lv, stampCost: () => {}, now: () => Date.now(),
    writerDepth: () => writer.depth(),
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 },
  });
  await tailer.start();
  await tailer.drainOnce();           // deterministic test hook: one full discovery+read cycle
  await writer.flushNow();
  const count1 = (db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c;
  expect(count1).toBeGreaterThan(5);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE session_id=? AND kind='assistant_message'").get(sid) as any).c).toBeGreaterThan(0);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE kind='task_update'").get() as any).c).toBe(1);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE source='pi'").get() as any).c).toBeGreaterThan(2);
  expect(lv.pidFreshMs(sid, Date.now())).not.toBeNull();             // registry fed liveness
  expect((db.raw.query("SELECT pid, transcript_path FROM sessions WHERE session_id=?").get(sid) as any).pid).toBeGreaterThan(0);
  await tailer.stop();
  // fresh tailer over the SAME db + files → zero new rows (deterministic ids + INSERT OR IGNORE)
  const tailer2 = new Tailer({ db, pipeline, liveness: lv, stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(),
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer2.start(); await tailer2.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(count1);
  await tailer2.stop();
  t.dispose();
}, 20_000);

test("appended lines picked up from stored offset; malformed trailing line skipped + counted", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, sid, proj } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(),
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce(); await writer.flushNow();
  const before = (db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c;
  appendFileSync(join(proj, `${sid}.jsonl`), JSON.stringify({ type: "ai-title", aiTitle: "fresh title", sessionId: sid }) + "\n" + "{garbage\n");
  await tailer.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(before + 1);
  expect(Number(db.getMeta("parser_malformed_lines") ?? 0)).toBeGreaterThanOrEqual(1);
  await tailer.stop(); t.dispose();
}, 20_000);

test("backpressure: writerDepth above high-water pauses reading, gap row on resume (§5.2, §6.4)", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  let depth = 50_000; // simulate a flooded writer
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => depth,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce();
  expect(tailer.stats().paused).toBe(true);
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(0); // nothing read while paused
  depth = 0;
  await tailer.drainOnce(); await writer.flushNow();
  expect(tailer.stats().paused).toBe(false);
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBeGreaterThan(0);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='tailer_paused'").get() as any).c).toBe(1);
  await tailer.stop(); t.dispose();
}, 20_000);

test("admission: outside-window files unwatched; maxWatched admits newest-first with overflow stat", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, proj } = fakeHome(t);
  const old = join(proj, "00000000-0000-4000-8000-000000000000.jsonl");
  writeFileSync(old, '{"type":"ai-title","aiTitle":"old","sessionId":"00000000-0000-4000-8000-000000000000"}\n');
  const past = (Date.now() - 90 * 86_400_000) / 1000;
  const { utimesSync } = await import("node:fs");
  utimesSync(old, past, past);                       // 90 days old, window is 30
  const { writer, pipeline } = makeStack(db);
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(),
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 2, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE session_id='00000000-0000-4000-8000-000000000000'").get() as any).c).toBe(0);
  const st = tailer.stats();
  expect(st.watched).toBeLessThanOrEqual(2);
  expect(st.overflow).toBeGreaterThan(0);            // more candidates than maxWatched
  await tailer.stop(); t.dispose();
}, 20_000);
```

- [ ] **Step 2: Run to verify failure**, then implement (`src/tail/tailer.ts`) — skeleton:

```ts
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { watch as chokidarWatch, type FSWatcher } from "chokidar"; // chokidar ^4: named exports only, NO globs — we watch explicit paths
import type { ArgusDb } from "../db";
import type { makePipeline } from "../pipeline";
import { Liveness } from "../liveness";
import { recordGap } from "../gaps";
import { getTailState, putTailState, setWatched, recordTailRow, invalidateFileRows } from "./state";
import { readIncremental } from "./reader";
import { parseCcLine, usedOffsetId } from "../parsers/cc";
import { parsePiLine } from "../parsers/pi";
import { parseRegistry } from "../parsers/cc-registry";
import { parseTaskFile } from "../parsers/cc-tasks";
import { parseAgentMeta } from "../parsers/cc-meta";
import { newCounters, type FileIdentity } from "../parsers/identity";

export interface TailerCfg {
  claudeDir: string | null; piDir: string | null;
  tailWindowDays: number; maxWatched: number; maxLineBytes: number;
  sweepMs?: number;   // discovery cadence (default 5_000; tests use 100)
  pollMs?: number;    // chokidar interval (default 400; tests use 80)
}
export interface TailerDeps {
  db: ArgusDb; pipeline: ReturnType<typeof makePipeline>;
  liveness: Liveness; stampCost: (env: Record<string, unknown>) => void;
  writerDepth: () => number; now: () => number; cfg: TailerCfg;
}
export interface TailerStats { watched: number; lagMs: number | null; paused: boolean; overflow: number }

type FileClass = "cc-main" | "cc-subagent" | "cc-registry" | "cc-task" | "cc-meta" | "pi-session";

const HIGH_WATER = 10_000, LOW_WATER = 5_000; // §5.2 tailer tier

export class Tailer {
  private watch: FSWatcher | null = null;
  private admitted = new Set<string>();
  private dirty = new Set<string>();
  private draining = false;
  private paused = false;
  private pausedSince: string | null = null;
  private overflow = 0;
  private lastDrainDoneAt: number | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private d: TailerDeps) {}

  async start(): Promise<void> {
    this.watch = chokidarWatch([], { usePolling: true, interval: this.d.cfg.pollMs ?? 400, binaryInterval: 1200, alwaysStat: true, ignoreInitial: false, awaitWriteFinish: false });
    this.watch.on("add", (p) => this.dirty.add(p));
    this.watch.on("change", (p) => this.dirty.add(p));
    this.sweep();                                    // initial discovery marks everything dirty via 'add'
    this.sweepTimer = setInterval(() => { this.sweep(); void this.drain(); }, this.d.cfg.sweepMs ?? 5_000);
    (this.sweepTimer as { unref?: () => void }).unref?.();
  }

  async stop(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    await this.watch?.close();
  }

  stats(): TailerStats {
    const lag = this.lastDrainDoneAt === null ? null : Math.max(0, this.d.now() - this.lastDrainDoneAt - (this.d.cfg.sweepMs ?? 5_000));
    return { watched: this.admitted.size, lagMs: lag, paused: this.paused, overflow: this.overflow };
  }

  /** Test hook + sweep body: one discovery + one full dirty-drain. */
  async drainOnce(): Promise<void> { this.sweep(); await this.drain(); }

  // ── discovery (B11): stat-only walk, bounded depth per root ──
  private sweep(): void {
    const cands: { path: string; mtimeMs: number; cls: FileClass }[] = [];
    const windowMs = this.d.cfg.tailWindowDays * 86_400_000;
    const cutoff = this.d.now() - windowMs;
    const push = (path: string, cls: FileClass) => {
      try { const st = statSync(path); if (st.isFile() && st.mtimeMs >= cutoff) cands.push({ path, mtimeMs: st.mtimeMs, cls }); } catch {}
    };
    const c = this.d.cfg.claudeDir;
    if (c !== null) {
      walk(join(c, "projects"), 4, (p) => {
        if (p.endsWith(".meta.json") && basename(dirname(p)) === "subagents") push(p, "cc-meta");
        else if (p.endsWith(".jsonl")) push(p, basename(dirname(p)) === "subagents" ? "cc-subagent" : "cc-main");
      });
      walk(join(c, "sessions"), 1, (p) => { if (p.endsWith(".json")) push(p, "cc-registry"); });
      walk(join(c, "tasks"), 2, (p) => { if (p.endsWith(".json")) push(p, "cc-task"); });
    }
    if (this.d.cfg.piDir !== null) {
      walk(join(this.d.cfg.piDir, "sessions"), 2, (p) => { if (p.endsWith(".jsonl")) push(p, "pi-session"); });
    }
    cands.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const next = new Set(cands.slice(0, this.d.cfg.maxWatched).map((x) => x.path));
    this.overflow = Math.max(0, cands.length - next.size);
    this.classOf = new Map(cands.map((x) => [x.path, x.cls]));
    for (const p of this.admitted) if (!next.has(p)) { this.watch?.unwatch(p); setWatched(this.d.db, p, 0); }
    for (const p of next) if (!this.admitted.has(p)) { this.watch?.add(p); this.dirty.add(p); }
    this.admitted = next;
  }
  private classOf = new Map<string, FileClass>();

  // ── drain: serialize file work; honor backpressure pause (§5.2) ──
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      if (this.paused && this.d.writerDepth() >= LOW_WATER) return;          // still flooded
      if (this.paused) {                                                      // resume: durable gap (§6.4)
        recordGap(this.d.db, { source: "all", session_id: null, from_ts: this.pausedSince!, to_ts: new Date(this.d.now()).toISOString(), reason: "tailer_paused", kinds_possibly_lost: [] });
        this.paused = false; this.pausedSince = null;
      }
      for (const path of [...this.dirty]) {
        if (this.d.writerDepth() > HIGH_WATER) {                              // pause: stop reading, files wait
          if (!this.paused) { this.paused = true; this.pausedSince = new Date(this.d.now()).toISOString(); }
          return;
        }
        this.dirty.delete(path);
        try { this.processFile(path); } catch { this.d.db.bumpCounter("tailer_file_errors"); }
      }
      this.lastDrainDoneAt = this.d.now();
    } finally { this.draining = false; }
  }

  private processFile(path: string): void {
    const cls = this.classOf.get(path) ?? (path.endsWith(".jsonl") ? "cc-main" : "cc-registry");
    if (cls === "cc-registry") return this.processRegistry(path);
    if (cls === "cc-task") return this.processTask(path);
    if (cls === "cc-meta") return this.processMeta(path);
    return this.processJsonl(path, cls);
  }

  private processJsonl(path: string, cls: FileClass): void {
    const st = getTailState(this.d.db, path);
    let cur = { offset: st?.byte_offset ?? 0, headSha: st?.head_sha ?? null, size: st?.size ?? 0 };
    let r = readIncremental(path, cur, this.d.cfg.maxLineBytes);
    if (r.reread) {                                                          // §3.3 invalidation
      invalidateFileRows(this.d.db, path);
      cur = { offset: 0, headSha: null, size: 0 };
      r = readIncremental(path, cur, this.d.cfg.maxLineBytes);
    }
    if (r.oversize > 0) this.d.db.bumpCounter("parser_oversize_lines", r.oversize);
    if (r.lines.length === 0 && r.newOffset === cur.offset) { this.saveState(path, r); return; }
    const ident = this.identityFor(path, cls);
    const c = newCounters();
    const fileMtimeIso = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const drafts: Record<string, unknown>[] = [];
    const offsetRows: string[] = [];
    for (const line of r.lines) {
      let obj: unknown;
      try { obj = JSON.parse(line.text); } catch { c.malformed++; continue; }
      const out = cls === "pi-session" ? parsePiLine(obj, ident, c) : parseCcLine(obj, ident, line.byteOffset, c);
      for (const d of out) {
        if (d.ts === new Date(0).toISOString()) d.ts = fileMtimeIso;        // uuid-less CC lines carry no timestamp
        if (cls !== "pi-session" && usedOffsetId(obj)) offsetRows.push(d.event_id as string);
        if (d.source === "cc") this.d.stampCost(d);                          // §7: tail CC usage rows cost-stamp like the cc route
        drafts.push(d);
      }
    }
    // PI identity: first line of a pi file is the header; ident.sessionId comes from it (cached)
    this.bumpCounters(c, ident.sessionId);
    let allAccepted = true;
    for (let i = 0; i < drafts.length; i += 500) {                           // B9: chunked ingest
      const res = this.d.pipeline.ingest(drafts.slice(i, i + 500));
      if (res.backpressure) { allAccepted = false; break; }
    }
    if (allAccepted) {
      for (const id of offsetRows) recordTailRow(this.d.db, path, id);
      this.saveState(path, r);
      if (cls === "cc-main") this.d.db.raw.run("UPDATE sessions SET transcript_path=? WHERE session_id=? AND transcript_path IS NULL", [path, ident.sessionId]);
    }
    // not accepted → offsets NOT advanced; the file stays dirty for the next drain
    if (!allAccepted) this.dirty.add(path);
  }

  private identityFor(path: string, cls: FileClass): FileIdentity {
    if (cls === "cc-subagent") {
      const agentId = basename(path).replace(/\.jsonl$/, "");
      const sessionDir = dirname(dirname(path));                              // …/<sessionId>/subagents/x.jsonl
      return { sessionId: basename(sessionDir), filePath: path, agentId, parentAgentId: null, isSubagent: true };
    }
    if (cls === "pi-session") {
      const cached = this.piSid.get(path);
      if (cached) return { sessionId: cached, filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      try {
        const first = readFileSync(path, "utf8").slice(0, 4096).split("\n")[0]!;
        const h = JSON.parse(first);
        const sid = typeof h.id === "string" && h.id !== "" ? h.id : basename(path).replace(/\.jsonl$/, "");
        this.piSid.set(path, sid);
        return { sessionId: sid, filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      } catch {
        return { sessionId: basename(path).replace(/\.jsonl$/, ""), filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      }
    }
    return { sessionId: basename(path).replace(/\.jsonl$/, ""), filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
  }
  private piSid = new Map<string, string>();

  private processRegistry(path: string): void {
    const text = readSafe(path); if (text === null) return;
    const rec = parseRegistry(text); if (rec === null) return;
    this.d.liveness.feed(rec.sessionId, rec.updatedAtMs);                    // B9
    // §4.2a starting/headless: ensure a sessions row exists; COALESCE keeps derive's writes
    this.d.db.raw.run(
      `INSERT INTO sessions (session_id, source, source_app, cwd, pid, status, session_version)
       VALUES (?, 'cc', ?, ?, ?, 'unknown', 0)
       ON CONFLICT(session_id) DO UPDATE SET
         pid = excluded.pid,
         cwd = COALESCE(sessions.cwd, excluded.cwd),
         source_app = COALESCE(sessions.source_app, excluded.source_app)`,
      [rec.sessionId, leafOf(rec.cwd), rec.cwd, rec.pid]);
  }

  private processTask(path: string): void {
    if (basename(path).startsWith(".")) return;                              // .lock
    const text = readSafe(path); if (text === null) return;
    const sid = basename(dirname(path));
    const mtime = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const d = parseTaskFile(text, sid, mtime);
    if (d !== null) this.d.pipeline.ingest([d]);
  }

  private processMeta(path: string): void {
    const text = readSafe(path); if (text === null) return;
    const agentId = basename(path).replace(/\.meta\.json$/, "");
    const sid = basename(dirname(dirname(path)));
    const mtime = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const d = parseAgentMeta(text, sid, agentId, mtime);
    if (d !== null) this.d.pipeline.ingest([d]);
  }

  private saveState(path: string, r: { newOffset: number; newSize: number; headSha: string | null }): void {
    putTailState(this.d.db, path, { byte_offset: r.newOffset, size: r.newSize, mtime: statSafe(path)?.mtimeMs ?? 0, head_sha: r.headSha, watched: 1 });
  }

  private bumpCounters(c: { malformed: number; unmapped: number; identityMismatch: number }, sid: string): void {
    if (c.malformed > 0) this.d.db.bumpCounter("parser_malformed_lines", c.malformed);
    if (c.unmapped > 0) this.d.db.bumpCounter("parser_unmapped_lines", c.unmapped);
    if (c.identityMismatch > 0) this.d.db.bumpCounter("parser_identity_mismatch", c.identityMismatch);
    if (c.malformed > 0 || c.identityMismatch > 0) {
      this.d.db.raw.run(
        `UPDATE sessions SET parser_malformed_lines = COALESCE(parser_malformed_lines,0)+?,
                             parser_identity_mismatch = COALESCE(parser_identity_mismatch,0)+? WHERE session_id=?`,
        [c.malformed, c.identityMismatch, sid]);
    }
  }
}

function walk(root: string, depth: number, fn: (p: string) => void): void {
  if (depth < 0) return;
  let entries: import("node:fs").Dirent[];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = join(root, e.name);
    if (e.isDirectory()) walk(p, depth - 1, fn);
    else fn(p);
  }
}
function readSafe(p: string): string | null { try { return readFileSync(p, "utf8"); } catch { return null; } }
function statSafe(p: string): import("node:fs").Stats | null { try { return statSync(p); } catch { return null; } }
function leafOf(cwd: string): string { const parts = cwd.split(/[/\\]+/).filter(Boolean); return parts[parts.length - 1] ?? ""; }
```

PROBE before finishing: chokidar v4's `unwatch` on explicit file paths, and whether `ignoreInitial:false` re-fires `add` for paths added via `.add()` (it should — that's how cold-start backfill enters the dirty set). If chokidar's polling proves flaky in tests, the dirty-set + sweep architecture means tests can rely on `drainOnce()` (which sweeps + drains synchronously) — the chokidar layer only matters for sub-sweep latency in production.

- [ ] **Step 3: Verify** — `bun test test/tailer.test.ts` → PASS (give it a few runs — watch for timing flakes; tests must rely on `drainOnce`, never sleeps); full suite + typecheck green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): polling tailer with bounded watch-set, pause/resume, deterministic replay (§3.3, B9, B11)"`

---

### Task 9: seq-gaps.ts — PI seq-hole detection → gap rows (§6.4)

**Files:** Create `src/seq-gaps.ts`, `test/seq-gaps.test.ts`

- [ ] **Step 1: Failing test** (`test/seq-gaps.test.ts`):

```ts
import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { SeqTracker } from "../src/seq-gaps";
import { ingestWithElection } from "../src/election";
import { EnvelopeSchema } from "../src/types";

const ins = (db: any, seq: number, ts: string) => {
  let id: number | null = null;
  db.raw.transaction(() => {
    id = ingestWithElection(db, EnvelopeSchema.parse({ source: "pi", session_id: "p1", kind: "turn_start", seq, ts, ingest_path: "ext" }));
  })();
  return id!;
};

test("contiguous seq → no gap; hole → one gap row; epoch reset (seq drops) → no gap", () => {
  const db = tmpDb();
  const tr = new SeqTracker(db);
  tr.noteBatch([ins(db, 1, "2026-06-10T01:00:00Z"), ins(db, 2, "2026-06-10T01:00:01Z")]);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps").get() as any).c).toBe(0);
  tr.noteBatch([ins(db, 7, "2026-06-10T01:00:05Z")]);     // hole: 3..6 lost (ring overflow)
  const gaps = db.raw.query("SELECT * FROM gaps WHERE reason='pi_seq_hole'").all() as any[];
  expect(gaps.length).toBe(1);
  expect(gaps[0].session_id).toBe("p1");
  expect(gaps[0].source).toBe("pi");
  tr.noteBatch([ins(db, 1, "2026-06-10T02:00:00Z")]);     // extension restart: new epoch
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='pi_seq_hole'").get() as any).c).toBe(1);
});

test("tracker lazy-inits from DB max(seq) after a server restart", () => {
  const db = tmpDb();
  ins(db, 1, "2026-06-10T01:00:00Z"); ins(db, 2, "2026-06-10T01:00:01Z");
  const tr = new SeqTracker(db);                           // fresh instance, no in-memory state
  tr.noteBatch([ins(db, 9, "2026-06-10T01:01:00Z")]);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='pi_seq_hole'").get() as any).c).toBe(1);
});
```

- [ ] **Step 2: Implement** (`src/seq-gaps.ts`):

```ts
import type { ArgusDb } from "./db";
import { recordGap } from "./gaps";

/** §6.4: PI ring-buffer overflow surfaces as seq holes on push rows. A seq DECREASE is an
 *  extension restart (new epoch), never a hole. Lazy-init per session from MAX(seq) so a
 *  server restart can't fire false holes. Called from onFlush AFTER commit. */
export class SeqTracker {
  private last = new Map<string, { seq: number; ts: string }>();

  constructor(private db: ArgusDb) {}

  noteBatch(rowids: number[]): void {
    if (rowids.length === 0) return;
    const rows = this.db.raw.query<any, any[]>(
      `SELECT session_id, seq, ts FROM events
       WHERE id IN (${rowids.map(() => "?").join(",")}) AND source='pi' AND seq IS NOT NULL AND ingest_path != 'tail'
       ORDER BY session_id, seq`
    ).all(...rowids);
    for (const r of rows) {
      let prev = this.last.get(r.session_id);
      if (prev === undefined) {
        const m = this.db.raw.query<{ s: number | null; t: string | null }, [string, number]>(
          "SELECT MAX(seq) s, MAX(ts) t FROM events WHERE source='pi' AND session_id=? AND seq IS NOT NULL AND id NOT IN (SELECT value FROM json_each(?))"
        ).get(r.session_id, JSON.stringify(rowids)) as any;
        prev = m?.s != null ? { seq: m.s, ts: m.t ?? r.ts } : undefined;
      }
      if (prev !== undefined && r.seq > prev.seq + 1) {
        recordGap(this.db, { source: "pi", session_id: r.session_id, from_ts: prev.ts, to_ts: r.ts, reason: "pi_seq_hole",
          kinds_possibly_lost: ["turn_start", "turn_end", "tool_start", "tool_end", "assistant_message"] });
      }
      const cur = this.last.get(r.session_id);
      if (cur === undefined || r.seq > cur.seq || r.seq < cur.seq - 1) this.last.set(r.session_id, { seq: r.seq, ts: r.ts });
    }
  }
}
```

CAREFUL: the lazy-init query must EXCLUDE the rows in this very batch (they're already committed when onFlush fires) — the `json_each` exclusion above does that; probe it with the second test before trusting it (bun:sqlite parameter binding for json_each is the fiddly bit; a two-query fallback — max(seq) with `id < MIN(rowids)` — is acceptable if cleaner).

- [ ] **Step 3: Verify + commit** — `bun test test/seq-gaps.test.ts` → PASS; suite green. `git add -A && git commit -m "feat(capture): PI seq-hole gap detection (§6.4)"`

---
### Task 10: integrations/cc/argus-cc-shim.mjs — the dumb unbreakable shim (§3.1, G3 ★)

Single file, ZERO deps, runs under the user's **node** (not bun). Contract: read stdin fully → POST raw body + ts → swallow ALL errors → `exit(0)` unconditionally. Never logs, never writes files, never reads anything but stdin (+argv/env for the URL). `AbortSignal.timeout(1500)`.

**Files:** Create `integrations/cc/argus-cc-shim.mjs`, `test/shim.test.ts`

- [ ] **Step 1: The shim** (`integrations/cc/argus-cc-shim.mjs`):

```js
#!/usr/bin/env node
// ARGUS CC hook shim (§3.1). G3: observability can never harm the observed.
// - always exits 0, no matter what
// - never logs, never writes files, reads only stdin
// - 1500ms abort cap (CC's own hook timeout is 5s; async:true means CC doesn't wait)
// - URL override: argv[2] (installer-written for custom ports) else ARGUS_URL env else default.
//   FLAG/Appendix-B: §12.9 says "no argv"; a single quoted absolute URL is quoting-safe and
//   is the only way a custom port can reach a command-mode shim. Default stays hardcoded.
// - source_app/cwd hoisting happens SERVER-side in wrapRawCcHook (§4.3) — one implementation.
const url = process.argv[2] || process.env.ARGUS_URL || "http://127.0.0.1:27487/api/ingest/cc";

let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { data += c; });
process.stdin.on("error", () => { process.exit(0); });
process.stdin.on("end", () => {
  let body;
  try {
    const o = JSON.parse(data);
    o.ts = new Date().toISOString();
    body = JSON.stringify(o);
  } catch {
    body = JSON.stringify({ hook_event_name: "malformed_stdin", raw: String(data).slice(0, 32000), ts: new Date().toISOString() });
  }
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(1500) })
    .catch(() => {})
    .finally(() => { process.exit(0); });
});
```

- [ ] **Step 2: Characterization tests** (`test/shim.test.ts`) — spawn REAL `node`, probe failure modes:

```ts
import { test, expect } from "bun:test";
import { join } from "node:path";

const SHIM = join(import.meta.dir, "..", "integrations", "cc", "argus-cc-shim.mjs");

async function runShim(stdin: string, url: string): Promise<{ code: number; out: string; err: string; ms: number }> {
  const t0 = Date.now();
  const p = Bun.spawn(["node", SHIM, url], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  p.stdin.write(stdin); p.stdin.end();
  const code = await p.exited;
  return { code, out: await new Response(p.stdout).text(), err: await new Response(p.stderr).text(), ms: Date.now() - t0 };
}

test("happy path: forwards stdin + ts to the collector, exit 0, silent", async () => {
  let received: any = null;
  const srv = Bun.serve({ port: 0, fetch: async (req) => { received = await req.json(); return new Response("{}"); } });
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: "E:/proj" }), `http://127.0.0.1:${srv.port}/api/ingest/cc`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(r.out).toBe(""); expect(r.err).toBe("");          // NEVER logs (§3.1)
  expect(received.hook_event_name).toBe("Stop");
  expect(received.session_id).toBe("s1");
  expect(typeof received.ts).toBe("string");
});

test("collector down: exit 0, fast, silent", async () => {
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop", session_id: "s1" }), "http://127.0.0.1:1/api/ingest/cc");
  expect(r.code).toBe(0); expect(r.out + r.err).toBe("");
  expect(r.ms).toBeLessThan(3_000);
});

test("collector hangs: abort at ~1500ms, exit 0 (G3 timing ladder §13)", async () => {
  const srv = Bun.serve({ port: 0, fetch: () => new Promise(() => {}) });  // never responds
  const r = await runShim(JSON.stringify({ hook_event_name: "Stop" }), `http://127.0.0.1:${srv.port}/x`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(r.ms).toBeGreaterThan(1_200); expect(r.ms).toBeLessThan(4_000);
});

test("garbage stdin: wrapped as malformed_stdin, exit 0", async () => {
  let received: any = null;
  const srv = Bun.serve({ port: 0, fetch: async (req) => { received = await req.json(); return new Response("{}"); } });
  const r = await runShim("this is { not json", `http://127.0.0.1:${srv.port}/x`);
  srv.stop(true);
  expect(r.code).toBe(0);
  expect(received.hook_event_name).toBe("malformed_stdin");
  expect(received.raw).toContain("not json");
});

test("empty stdin: still exit 0", async () => {
  const r = await runShim("", "http://127.0.0.1:1/x");
  expect(r.code).toBe(0);
});
```

- [ ] **Step 3: Verify** — `bun test test/shim.test.ts` → PASS (requires `node` on PATH — it is, nvm4w).

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): CC hook shim with characterization suite (§3.1, G3)"`

FLAG (report): argv-URL override vs §12.9 "no argv" (custom-port necessity).

---

### Task 11: integrations/pi/argus-pi.ts — the PI extension (§3.2, G3 ★, B2 ★)

Loaded in-process by PI from `~\.pi\agent\extensions\`. **Type-only** imports (erased; zero runtime deps beyond `node:crypto`). Architecture: a pure, dependency-injected core (`createArgusCore`) + a thin default-export factory wiring PI events to it. Tests drive the core with fakes AND assert the B2 key parity against the tail parser on the SAME fixture.

**Files:** Create `integrations/pi/pi-types.d.ts`, `integrations/pi/argus-pi.ts`, `test/pi-ext.test.ts`

- [ ] **Step 1: Vendored minimal types** (`integrations/pi/pi-types.d.ts`) — transcribed from the installed `@earendil-works/pi-coding-agent@0.78.1` `dist/core/extensions/types.d.ts`; keep ONLY what argus uses:

```ts
/** Minimal PI extension surface (vendored from @earendil-works/pi-coding-agent 0.78.1).
 *  Type-only — argus-pi.ts must compile in this repo without the PI package installed. */
export interface PiExtensionContext {
  ui: { setStatus(key: string, text: string | undefined): void };
  cwd: string;
  sessionManager: { getSessionId(): string; getCwd?(): string };
  model: { id?: string; provider?: string } | undefined;
  getSystemPrompt(): string;
}
export type PiHandler<E> = (event: E, ctx: PiExtensionContext) => void | Promise<void>;
export interface PiExtensionAPI {
  on(event: string, handler: PiHandler<any>): void;
}
```

- [ ] **Step 2: Failing test** (`test/pi-ext.test.ts`):

```ts
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import defaultExport, { createArgusCore, EXT_KIND_MAP, SUBSCRIBED_EVENTS } from "../integrations/pi/argus-pi";
import { parsePiLine } from "../src/parsers/pi";
import { newCounters } from "../src/parsers/identity";
import { EnvelopeSchema } from "../src/types";
import { natKeyOf } from "../src/election";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");
const piLines = readFileSync(join(FIX, "pi-session.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const assistant = piLines.find((l) => l.type === "message" && l.message?.role === "assistant")!;
const sid = piLines.find((l) => l.type === "session")!.id as string;

const fakeCtx = (over: any = {}) => ({
  ui: { setStatus: (_k: string, _t: string | undefined) => {} },
  cwd: "E:/proj/x",
  sessionManager: { getSessionId: () => sid },
  model: { id: "claude-fable-5", provider: "anthropic" },
  getSystemPrompt: () => "system prompt body",
  ...over,
});

function makeCore(posts: { url: string; body: any }[], opts: { failPosts?: boolean } = {}) {
  return createArgusCore({
    post: async (url, body) => { if (opts.failPosts) throw new Error("down"); posts.push({ url, body }); },
    now: () => Date.parse("2026-06-10T12:00:00.000Z"),
    batchMax: 50, batchMs: 500, ringMax: 500,
  });
}

test("message_update is NEVER subscribed (the documented O(N²) firehose, §3.2 ★)", () => {
  expect(SUBSCRIBED_EVENTS).not.toContain("message_update");
  const seen: string[] = [];
  defaultExport({ on: (ev: string) => { seen.push(ev); } } as any);
  expect(seen).not.toContain("message_update");
  for (const ev of ["session_start", "session_shutdown", "before_agent_start", "agent_start", "agent_end", "turn_start", "turn_end", "message_end", "tool_call", "tool_result", "model_select", "session_compact"]) {
    expect(seen).toContain(ev);
  }
});

test("message_end(assistant) → envelope with usage, reported cost, responseId hoist; natKey CONVERGES with tail parser (B2 ★★)", async () => {
  const posts: any[] = [];
  const core = makeCore(posts);
  core.handle("session_start", { type: "session_start", reason: "startup" }, fakeCtx());
  core.handle("message_end", { type: "message_end", message: assistant.message }, fakeCtx());
  await core.flushNow();
  const batch = posts.find((p) => p.url.endsWith("/api/ingest/pi"));
  const env = EnvelopeSchema.parse(batch.body.events.find((e: any) => e.kind === "assistant_message"));
  expect(env.usage.cost_usd).toBe(assistant.message.usage.cost.total);
  expect(env.usage.cost_source).toBe("reported");
  expect(env.seq).toBeGreaterThan(0);
  const tailEnv = EnvelopeSchema.parse(
    parsePiLine(assistant, { sessionId: sid, filePath: "f", agentId: null, parentAgentId: null, isSubagent: false }, newCounters())
      .find((d) => d.kind === "assistant_message"));
  expect(natKeyOf(env)).toBe(natKeyOf(tailEnv));
  expect(natKeyOf(env)).not.toBeNull();
});

test("non-assistant message_end is skipped (tool results ride the tool_result event)", async () => {
  const posts: any[] = [];
  const core = makeCore(posts);
  core.handle("message_end", { type: "message_end", message: { role: "toolResult", toolCallId: "x" } }, fakeCtx());
  await core.flushNow();
  expect(posts.flatMap((p) => p.body.events ?? [])).toHaveLength(0);
});

test("batching: 50-cap flush + seq strictly monotonic from 1", async () => {
  const posts: any[] = [];
  const core = makeCore(posts);
  for (let i = 0; i < 60; i++) core.handle("turn_start", { type: "turn_start", turnIndex: i, timestamp: 0 }, fakeCtx());
  await core.flushNow();
  const all = posts.flatMap((p) => p.body.events);
  expect(all.length).toBe(60);
  expect(posts[0].body.events.length).toBe(50);            // size-triggered flush
  expect(all.map((e: any) => e.seq)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
});

test("ring buffer: failed posts retained ≤500 drop-oldest, re-sent on recovery (§3.2)", async () => {
  const posts: any[] = [];
  let down = true;
  const core = createArgusCore({ post: async (url, body) => { if (down) throw new Error("x"); posts.push({ url, body }); }, now: () => 0, batchMax: 50, batchMs: 500, ringMax: 500 });
  for (let i = 0; i < 520; i++) core.handle("turn_start", { type: "turn_start", turnIndex: i, timestamp: 0 }, fakeCtx());
  await core.flushNow();                                    // all fail → ring holds newest 500
  expect(posts.length).toBe(0);
  expect(core.stats().buffered).toBe(500);
  down = false;
  await core.flushNow();
  const seqs = posts.flatMap((p) => p.body.events).map((e: any) => e.seq);
  expect(seqs.length).toBe(500);
  expect(Math.min(...seqs)).toBe(21);                       // oldest 20 dropped
});

test("containment: a poisoned event never throws out of handle() (G3 ★)", () => {
  const core = makeCore([]);
  const evil = new Proxy({}, { get() { throw new Error("boom"); } });
  expect(() => core.handle("message_end", evil as any, fakeCtx())).not.toThrow();
  expect(core.stats().handlerErrors).toBeGreaterThan(0);
});

test("boot snapshot (before_agent_start): sha256+bytes of system prompt, never the body (§3.2)", async () => {
  const posts: any[] = [];
  const core = makeCore(posts);
  core.handle("before_agent_start", { type: "before_agent_start", prompt: "secret user prompt" }, fakeCtx());
  await core.flushNow();
  const ev = posts.flatMap((p) => p.body.events).find((e: any) => e.kind === "agent_start");
  expect(ev.payload.system_prompt_sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(ev.payload.system_prompt_bytes).toBeGreaterThan(0);
  expect(JSON.stringify(ev.payload)).not.toContain("system prompt body");
});
```

- [ ] **Step 3: Implement** (`integrations/pi/argus-pi.ts`) — skeleton:

```ts
/** ARGUS PI extension (§3.2). In-process; G3 containment; type-only imports (erased).
 *  All host targets hardcode 127.0.0.1 — never localhost (§2 IPv6 incident class). */
import { createHash } from "node:crypto";
import type { PiExtensionAPI, PiExtensionContext } from "./pi-types.d.ts";

const INGEST = "http://127.0.0.1:27487/api/ingest/pi";
const HEALTH = "http://127.0.0.1:27487/healthz";

/** §4.4 PI-ext column (canonical; the exhaustiveness test imports this). */
export const EXT_KIND_MAP: Record<string, string> = {
  session_start: "session_start",
  session_shutdown: "session_end",
  before_agent_start: "agent_start",
  agent_start: "agent_start",
  agent_end: "agent_end",
  turn_start: "turn_start",
  turn_end: "turn_end",
  message_end: "assistant_message",
  tool_call: "tool_start",
  tool_result: "tool_end",
  model_select: "model_change",
  session_compact: "compaction",
};
export const SUBSCRIBED_EVENTS = Object.keys(EXT_KIND_MAP); // message_update DELIBERATELY absent (§3.2)

interface CoreDeps {
  post: (url: string, body: unknown) => Promise<void>;
  now: () => number;
  batchMax: number; batchMs: number; ringMax: number;
  onStatus?: (text: string | undefined) => void;
}

export function createArgusCore(d: CoreDeps) {
  let seq = 0;
  let queue: Record<string, unknown>[] = [];
  let ring: Record<string, unknown>[] = [];
  let handlerErrors = 0;
  let rejections = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
  const iso = () => new Date(d.now()).toISOString();
  const leaf = (p: string) => { const a = p.split(/[/\\]+/).filter(Boolean); return a[a.length - 1] ?? ""; };

  function envelope(kind: string, ctx: PiExtensionContext, name: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { source: "pi", session_id: ctx.sessionManager.getSessionId(), seq: ++seq, ts: iso(), kind, name,
      cwd: ctx.cwd ?? "", source_app: leaf(ctx.cwd ?? ""), ingest_path: "ext", payload, ...extra };
  }

  function push(e: Record<string, unknown>): void {
    queue.push(e);
    if (queue.length >= d.batchMax) void flush();
    else if (timer === null) { timer = setTimeout(() => void flush(), d.batchMs); (timer as any).unref?.(); }
  }

  async function flush(): Promise<void> {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    const batch = [...ring, ...queue];
    ring = []; queue = [];
    if (batch.length === 0) return;
    try {
      // ≤batchMax per POST; everything beyond rides the next call
      for (let i = 0; i < batch.length; i += d.batchMax) await d.post(INGEST, { events: batch.slice(i, i + d.batchMax) });
      d.onStatus?.("◉ argus");
    } catch {
      ring = batch.slice(-d.ringMax);                       // drop-oldest (§3.2)
      d.onStatus?.(undefined);
    }
  }

  function handleInner(event: string, ev: any, ctx: PiExtensionContext): void {
    if (event === "session_start") { seq = 0; push(envelope("session_start", ctx, String(ev?.reason ?? ""), { reason: ev?.reason })); return; }
    if (event === "session_shutdown") { push(envelope("session_end", ctx, String(ev?.reason ?? ""), { reason: ev?.reason })); void flush(); return; }
    if (event === "before_agent_start") {
      let sp = ""; try { sp = ctx.getSystemPrompt(); } catch {}
      push(envelope("agent_start", ctx, "before_agent_start", {
        system_prompt_sha256: sha256(sp), system_prompt_bytes: Buffer.byteLength(sp, "utf8"),
        model: ctx.model?.id ?? null,                       // names/hashes only — NEVER bodies (§3.2/§11.3)
      }, { model: ctx.model?.id ?? null, provider: ctx.model?.provider ?? null }));
      return;
    }
    if (event === "message_end") {
      const m = ev?.message;
      if (!m || m.role !== "assistant") return;             // assistant only (§3.2)
      const u = m.usage ?? {};
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      const cost = u?.cost && typeof u.cost.total === "number" ? u.cost.total : null;
      push(envelope("assistant_message", ctx, "", {
        // B2 ★: responseId top-level so push and tail resolve the SAME natKey chain member
        ...(typeof m.responseId === "string" || typeof m.responseId === "number" ? { responseId: m.responseId } : {}),
        stopReason: m.stopReason ?? null, model: m.model ?? null,
      }, {
        model: m.model ?? null, provider: m.provider ?? null,
        usage: { input: n(u.input), output: n(u.output), cache_read: n(u.cacheRead), cache_write: n(u.cacheWrite), cost_usd: cost, cost_source: cost !== null ? "reported" : null },
      }));
      return;
    }
    if (event === "tool_call") { push(envelope("tool_start", ctx, String(ev?.toolName ?? ev?.type ?? "tool"), { call_id: ev?.toolCallId ?? null, args_summary: undefined })); return; }
    if (event === "tool_result") { push(envelope("tool_end", ctx, String(ev?.toolName ?? ""), { call_id: ev?.toolCallId ?? null, status: ev?.isError === true ? "error" : "ok" })); return; }
    if (event === "model_select") { push(envelope("model_change", ctx, String(ev?.model?.id ?? ""), { previous: ev?.previousModel?.id ?? null }, { model: ev?.model?.id ?? null, provider: ev?.model?.provider ?? null })); return; }
    if (event === "session_compact") { push(envelope("compaction", ctx, "session_compact", { fromExtension: ev?.fromExtension ?? null })); return; }
    push(envelope(EXT_KIND_MAP[event] ?? "custom", ctx, event, {}));
  }

  return {
    /** G3: every entry is try/caught — a poisoned event can never escape into PI. */
    handle(event: string, ev: unknown, ctx: PiExtensionContext): void {
      try { handleInner(event, ev, ctx); } catch { handlerErrors++; }
    },
    flushNow: flush,
    noteRejection(): void { rejections++; },
    heartbeat(ctx: PiExtensionContext): void { try { push(envelope("heartbeat", ctx, "hb", {})); } catch { handlerErrors++; } },
    stats: () => ({ queued: queue.length, buffered: ring.length, handlerErrors, rejections, seq }),
  };
}

export default function (pi: PiExtensionAPI) {
  const core = createArgusCore({
    post: async (url, body) => {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(2_000) });
      if (!r.ok && r.status !== 503) throw new Error(String(r.status)); // 503 backpressure = drop-and-continue (§5.2)
    },
    now: () => Date.now(), batchMax: 50, batchMs: 500, ringMax: 500,
  });

  let hbTimer: ReturnType<typeof setInterval> | null = null;
  let statusCtx: PiExtensionContext | null = null;

  // §3.5 named residual: a process-wide guard; counts and swallows escaped rejections.
  // Registered once, additive — never removes other listeners.
  process.on("unhandledRejection", () => { core.noteRejection(); });

  for (const event of SUBSCRIBED_EVENTS) {
    pi.on(event, (ev: unknown, ctx: PiExtensionContext) => {
      statusCtx = ctx;
      if (event === "session_start") {
        try { ctx.ui.setStatus("argus", "◉ argus"); } catch {}
        fetch(HEALTH, { signal: AbortSignal.timeout(3_000) }).catch(() => { try { ctx.ui.setStatus("argus", undefined); } catch {} });
        if (hbTimer === null) { hbTimer = setInterval(() => { if (statusCtx) core.heartbeat(statusCtx); }, 30_000); (hbTimer as any).unref?.(); }
      }
      core.handle(event, ev, ctx);
      if (event === "session_shutdown" && hbTimer !== null) { clearInterval(hbTimer); hbTimer = null; }
    });
  }
}
```

NOTE the deliberate scope cuts (all design-conformant): `tool_call` posts call_id + tool name only (full args arrive via tail/hook paths; the ext stays cheap — §3.2 "≤1ms amortized"); turn/agent events forward minimal payloads. The B2 hoist + usage block is the load-bearing part.

- [ ] **Step 4: Verify** — `bun test test/pi-ext.test.ts` → PASS; `bun run typecheck` MUST pass with pi-types.d.ts (add `integrations` to tsconfig `include` if not picked up).

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(capture): PI extension with B2 key parity, ring buffer, G3 containment (§3.2)"`

FLAG (report): the `unhandledRejection` guard is process-wide inside PI (it changes default-crash behavior for the whole PI process) — §3.5 names the residual; confirm wording covers the cross-extension blast radius.

---

### Task 12: install-cc-hooks.mjs + uninstall — parse-merge-CAS installer (§12.13 ★)

Pure functions (`computeInstall`/`computeUninstall`/`isArgusEntry`) + an injectable CLI flow (`installFlow(deps)`), so every §12.13 fixture case is a unit test. Zero deps; runs under node OR bun (tests import it directly).

**Files:** Create `integrations/cc/install-cc-hooks.mjs`, `integrations/cc/uninstall-cc-hooks.mjs`, `test/installer-cc.test.ts`

- [ ] **Step 1: Failing test** (`test/installer-cc.test.ts`) — the §12.13 fixture set:

```ts
import { test, expect } from "bun:test";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "./helpers";
import { THE_14, MATCHER_EVENTS, isArgusEntry, computeInstall, computeUninstall, installFlow } from "../integrations/cc/install-cc-hooks.mjs";

const SHIM = "C:\\argus\\integrations\\cc\\argus-cc-shim.mjs";
// REAL orca-shaped coexistence fixture (verified live 2026-06-10)
const orca = () => ({
  hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: '"C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd"' }] }],
    PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: '"C:/Users/Tony Baloney/.orca/agent-hooks/claude-hook.cmd"' }] }],
  },
  otherTopLevel: { keep: true },
});

test("computeInstall: composes with existing hooks, node-launched, async, timeout 5, matcher on tool events", () => {
  const { next, changed } = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 });
  expect(changed).toBe(true);
  expect(next.otherTopLevel).toEqual({ keep: true });
  expect(next.hooks.PreToolUse.length).toBe(2);                              // orca entry survives
  expect(next.hooks.PreToolUse[0].hooks[0].command).toContain("claude-hook.cmd");
  const argus = next.hooks.PreToolUse.find((g: any) => g.hooks.some(isArgusEntry));
  expect(argus.matcher).toBe("*");                                           // MATCHER_EVENTS
  const entry = argus.hooks.find(isArgusEntry);
  expect(entry.command).toBe(`node "${SHIM}"`);                              // §12.9/§12.13 explicit node launcher
  expect(entry.async).toBe(true);
  expect(entry.timeout).toBe(5);                                             // SECONDS (§3.1)
  expect(next.hooks.SessionStart.find((g: any) => g.hooks.some(isArgusEntry)).matcher).toBeUndefined();
  for (const ev of THE_14) expect((next.hooks[ev] ?? []).some((g: any) => g.hooks.some(isArgusEntry))).toBe(true);
});

test("idempotent: re-install over an installed file → changed:false, no dupes", () => {
  const once = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const twice = computeInstall(once, { shimPath: SHIM, http: false, url: null, events: THE_14 });
  expect(twice.changed).toBe(false);
  expect(JSON.stringify(twice.next)).toBe(JSON.stringify(once));
});

test("uninstall reverses by marker: argus gone, orca + unknown keys byte-identical, empty arrays pruned", () => {
  const installed = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const { next } = computeUninstall(installed);
  expect(JSON.stringify(next)).toBe(JSON.stringify(orca()));                 // perfect roundtrip
});

test("custom port http entries still identified (port-agnostic /api/ingest/cc match, §12.13)", () => {
  const withHttp = computeInstall(orca(), { shimPath: SHIM, http: true, url: "http://127.0.0.1:9999/api/ingest/cc", events: THE_14 }).next;
  const entry = withHttp.hooks.PreToolUse.find((g: any) => g.hooks.some(isArgusEntry)).hooks.find(isArgusEntry);
  expect(entry.type).toBe("http");
  expect(isArgusEntry({ type: "http", url: "http://127.0.0.1:31337/api/ingest/cc" })).toBe(true);
  expect(isArgusEntry({ type: "http", url: "http://127.0.0.1:31337/api/other" })).toBe(false);
  expect(isArgusEntry({ type: "command", command: 'node "C:\\x\\argus-cc-shim.mjs" "http://127.0.0.1:9999/api/ingest/cc"' })).toBe(true);
  expect(isArgusEntry({ type: "command", command: '"C:/other/tool.cmd"' })).toBe(false);
});

test("shim↔http transition: install --http over command-mode leaves ONLY http entries", () => {
  const cmdMode = computeInstall(orca(), { shimPath: SHIM, http: false, url: null, events: THE_14 }).next;
  const httpMode = computeInstall(cmdMode, { shimPath: SHIM, http: true, url: "http://127.0.0.1:27487/api/ingest/cc", events: THE_14 }).next;
  const allArgus = Object.values(httpMode.hooks).flat().flatMap((g: any) => g.hooks).filter(isArgusEntry);
  expect(allArgus.every((e: any) => e.type === "http")).toBe(true);
});

test("installFlow: malformed settings abort; CAS abort when file mutates in the confirm window; success writes atomically + backup", async () => {
  const t = tmpDir();
  const settings = join(t.path, "settings.json");
  // malformed
  writeFileSync(settings, "{ not json");
  let r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(2);
  // CAS abort: confirm callback mutates the file (simulates a concurrent CC write)
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, log: () => {},
    confirm: async () => { writeFileSync(settings, JSON.stringify({ hooks: {} }, null, 2)); return true; } });
  expect(r.code).toBe(3);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ hooks: {} });  // never blind-overwrote
  // success
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  const out = JSON.parse(readFileSync(settings, "utf8"));
  expect(Object.values(out.hooks).flat().flatMap((g: any) => g.hooks).filter(isArgusEntry).length).toBe(THE_14.length);
  expect(existsSync(r.backupPath!)).toBe(true);                              // disaster-recovery copy (§12.13)
  // kill-mid-write recovery: stale temp cleaned on next run
  writeFileSync(join(t.path, ".argus-tmp-999"), "junk");
  r = await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  expect(existsSync(join(t.path, ".argus-tmp-999"))).toBe(false);
  t.dispose();
});

test("uninstall flow roundtrips on disk", async () => {
  const t = tmpDir();
  const settings = join(t.path, "settings.json");
  writeFileSync(settings, JSON.stringify(orca(), null, 2));
  await installFlow({ settingsPath: settings, shimPath: SHIM, http: false, url: null, force: true, confirm: async () => true, log: () => {} });
  const r = await installFlow({ settingsPath: settings, mode: "uninstall", force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual(orca());
  t.dispose();
});
```

- [ ] **Step 2: Implement** (`integrations/cc/install-cc-hooks.mjs`) — key contracts (write the rest straightforwardly):

```js
// §12.13 installer. Zero deps; node ≥18. Markers are STRUCTURAL (parse objects, never grep):
// a command entry is argus's iff its command references argus-cc-shim.mjs; an http entry is
// argus's iff its URL pathname is exactly /api/ingest/cc (port-agnostic).
// FLAG/Appendix-B: the design's "structured marker field" would add an unknown key to CC's
// hook schema (strictness unverified → could break CC). Shape-matching satisfies the same
// contract without schema risk.
export const THE_14 = ["SessionStart","SessionEnd","UserPromptSubmit","PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest","Notification","Stop","SubagentStart","SubagentStop","PreCompact","TaskCompleted","TeammateIdle"];
export const MATCHER_EVENTS = new Set(["PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest"]);

export function knownEventsFor(versionString) {
  // conservative: any 2.x → THE_14 (verified 2.1.170); unknown → THE_14 (§3.1 fallback)
  return THE_14;
}

export function isArgusEntry(entry) {
  if (entry === null || typeof entry !== "object") return false;
  if (entry.type === "command" && typeof entry.command === "string") return entry.command.includes("argus-cc-shim.mjs");
  if (entry.type === "http" && typeof entry.url === "string") {
    try { return new URL(entry.url).pathname === "/api/ingest/cc"; } catch { return false; }
  }
  return false;
}

function argusEntry({ shimPath, http, url }) {
  if (http) return { type: "http", url: url ?? "http://127.0.0.1:27487/api/ingest/cc" };
  const cmd = url !== null && url !== undefined && url !== "http://127.0.0.1:27487/api/ingest/cc"
    ? `node "${shimPath}" "${url}"` : `node "${shimPath}"`;
  return { type: "command", command: cmd, async: true, timeout: 5 };          // timeout in SECONDS (§3.1)
}

/** Pure merge: strip every argus entry, then add ours per event. Groups that become empty
 *  are pruned; events whose array becomes empty are deleted (uninstall roundtrip). */
export function computeUninstall(settings) { /* …strip via isArgusEntry, prune, return {next, changed}… */ }
export function computeInstall(settings, opts) { /* …computeUninstall first, then append {matcher?:"*", hooks:[argusEntry]} per event; changed = deep-inequality… */ }

/** Injectable flow — the CLI calls this with real deps; tests inject confirm/log.
 *  Codes: 0 ok/no-change · 2 malformed settings · 3 CAS abort · 4 rename failed · 5 user declined.
 *  Sequence (§12.13): clean stale .argus-tmp-* → read ORIGINAL bytes → parse → compute →
 *  show diff → confirm() → RE-READ bytes, abort(3) unless identical to ORIGINAL → backup copy
 *  settings.json.argus-bak-<epoch> → write .argus-tmp-<pid> same dir + fsync → rename with
 *  5×50ms retry on EPERM/EBUSY/EACCES → re-read and verify bytes === intended. */
export async function installFlow(deps) { /* … */ }
```

CLI tail of the file (`import.meta.url === pathToFileURL(process.argv[1]).href` guard): parse `--settings <p> --http --url <u> --force --yes --uninstall --dry-run`; default settings path `join(homedir(), ".claude", "settings.json")`; running-CC advisory: any `~/.claude/sessions/*.json` with `updatedAt` fresher than 120s → warn + require `--force` (the CAS recheck is the real guard, §12.13). `uninstall-cc-hooks.mjs` = 3 lines: import `installFlow`, run with `mode:"uninstall"`.

- [ ] **Step 3: Verify** — `bun test test/installer-cc.test.ts` → PASS; suite green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "feat(capture): CC hooks installer with CAS atomic writes + §12.13 fixture set"`

FLAG (report): marker-by-shape instead of a marker FIELD (CC hook-schema strictness unverified).

---

### Task 13: PI extension installer (§12.13)

**Files:** Create `integrations/pi/install-pi-extension.mjs`, `integrations/pi/uninstall-pi-extension.mjs`, `test/installer-pi.test.ts`

- [ ] **Step 1: Failing test** (`test/installer-pi.test.ts`):

```ts
import { test, expect } from "bun:test";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "./helpers";
import { piInstallFlow } from "../integrations/pi/install-pi-extension.mjs";

const SRC = join(import.meta.dir, "..", "integrations", "pi", "argus-pi.ts");

test("install copies atomically (creates extensions dir); uninstall removes + lifecycle message", async () => {
  const t = tmpDir();
  const dest = join(t.path, "extensions", "argus-pi.ts");
  let r = await piInstallFlow({ srcPath: SRC, destPath: dest, force: true, confirm: async () => true, log: () => {} });
  expect(r.code).toBe(0);
  expect(readFileSync(dest, "utf8")).toBe(readFileSync(SRC, "utf8"));
  const msgs: string[] = [];
  r = await piInstallFlow({ destPath: dest, mode: "uninstall", force: true, confirm: async () => true, log: (m: string) => msgs.push(m) });
  expect(r.code).toBe(0);
  expect(existsSync(dest)).toBe(false);
  expect(msgs.join(" ")).toContain("next PI session");      // §12.13: deletion ≠ unload
  t.dispose();
});

test("overwrite of a DIFFERENT existing file requires confirm; declined → unchanged", async () => {
  const t = tmpDir();
  const dest = join(t.path, "extensions", "argus-pi.ts");
  mkdirSync(join(t.path, "extensions"), { recursive: true });
  writeFileSync(dest, "// user-modified variant");
  const r = await piInstallFlow({ srcPath: SRC, destPath: dest, force: false, confirm: async () => false, log: () => {} });
  expect(r.code).toBe(5);
  expect(readFileSync(dest, "utf8")).toBe("// user-modified variant");
  t.dispose();
});
```

- [ ] **Step 2: Implement** — `piInstallFlow(deps)`: mkdir -p dest dir → if dest exists and bytes differ → confirm (unless `--force`) → write `argus-pi.ts.argus-tmp-<pid>` → rename over (same retry helper as Task 12; copy it — these files must stay dep-free and standalone). Uninstall: delete if exists; ALWAYS log `removed; takes effect on the next PI session` (§12.13 lifecycle honesty). CLI: `--dest` (default `join(homedir(), ".pi", "agent", "extensions", "argus-pi.ts")`), `--force/--yes`.

- [ ] **Step 3: Verify + commit** — `bun test test/installer-pi.test.ts` → PASS. `git add -A && git commit -m "feat(capture): PI extension installer (§12.13)"`

---
### Task 14: exhaustiveness + identity invariant tests (§4.4, §4.2a ★ — the matrix is law)

Requires `HOOK_KIND_MAP` exported from api.ts — do that here (one-word change: `const` → `export const`), Task 15 builds on it.

**Files:** Create `test/exhaustiveness.test.ts`, `test/identity.test.ts`. Modify `src/api.ts` (export HOOK_KIND_MAP).

- [ ] **Step 1: Exhaustiveness test** (`test/exhaustiveness.test.ts`):

```ts
import { test, expect } from "bun:test";
import { KINDS } from "../src/types";
import { CC_LINE_KIND_MAP } from "../src/parsers/cc";
import { PI_LINE_KIND_MAP } from "../src/parsers/pi";
import { HOOK_KIND_MAP } from "../src/api";
import { EXT_KIND_MAP, SUBSCRIBED_EVENTS } from "../integrations/pi/argus-pi";

// §4.4: synthesized by the collector itself; no external producer BY DESIGN.
const SYNTHESIZED = new Set(["gap", "permission_decision"]);
// §4.4/K9: reserved pending verified payloads; never silently dropped (custom passthrough).
const RESERVED = new Set(["thinking"]);
// Producers that emit DERIVED kinds outside the four maps (cited§):
const EXTRA_PRODUCED = new Set([
  "task_update",        // cc-tasks parser (§4.4 tasks/*.json)
  "agent_start",        // cc-meta parser (§4.4 meta.json appearance)
  "session_start",      // pi header + cc first-line semantics ride the maps anyway
  "error",              // cc parser isApiErrorMessage branch + status-machine burst (§6.1)
  "heartbeat",          // pi ext heartbeat() (liveness only, §3.4)
  "session_end",        // (liveness-gone synthesis is a STATUS outcome, not an event — §4.4 footnote*)
  "branch_nav",         // PI_LINE_KIND_MAP message:branchSummary (also listed via map)
]);

test("§4.4(a): every enum kind has ≥1 producer OR is synthesized/reserved", () => {
  const produced = new Set<string>([
    ...Object.values(CC_LINE_KIND_MAP),
    ...Object.values(PI_LINE_KIND_MAP),
    ...Object.values(HOOK_KIND_MAP),
    ...Object.values(EXT_KIND_MAP),
    ...EXTRA_PRODUCED,
  ]);
  const uncovered = KINDS.filter((k) => !produced.has(k) && !SYNTHESIZED.has(k) && !RESERVED.has(k));
  expect(uncovered).toEqual([]);   // a kind with no producer is a defect (§4.4)
});

test("§4.4(b): every observed line/hook/ext type maps to a kind (no silent drops)", () => {
  // Observed unions, verified live 2026-06-10 (evidence/identity-fixtures/README.md)
  const ccObserved = ["user","assistant","attachment","system","ai-title","mode","permission-mode","last-prompt","queue-operation","file-history-snapshot"];
  for (const t of ccObserved) expect(CC_LINE_KIND_MAP[t], `cc line type ${t}`).toBeDefined();
  const piObserved = ["session","model_change","thinking_level_change","message:user","message:assistant","message:toolResult"];
  for (const t of piObserved) expect(PI_LINE_KIND_MAP[t], `pi line type ${t}`).toBeDefined();
  const the14 = ["SessionStart","SessionEnd","UserPromptSubmit","PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest","Notification","Stop","SubagentStart","SubagentStop","PreCompact","TaskCompleted","TeammateIdle"];
  for (const h of the14) expect(HOOK_KIND_MAP[h], `hook ${h}`).toBeDefined();
  for (const e of SUBSCRIBED_EVENTS) expect(EXT_KIND_MAP[e], `ext event ${e}`).toBeDefined();
});

test("§4.4 row spot-checks: hook-only kinds, ext-only kinds, pi-tail-only kinds", () => {
  const inMap = (m: Record<string, string>, kind: string) => Object.values(m).includes(kind);
  expect(inMap(HOOK_KIND_MAP, "permission_request")).toBe(true);   // P: hook-only
  expect(inMap(CC_LINE_KIND_MAP, "permission_request")).toBe(false);
  expect(inMap(PI_LINE_KIND_MAP, "permission_request")).toBe(false);
  expect(inMap(EXT_KIND_MAP, "permission_request")).toBe(false);
  expect(inMap(HOOK_KIND_MAP, "notification")).toBe(true);         // P: hook-only
  expect(inMap(EXT_KIND_MAP, "turn_start")).toBe(true);            // P: ext-only
  expect(inMap(CC_LINE_KIND_MAP, "turn_start")).toBe(false);
  expect(inMap(PI_LINE_KIND_MAP, "branch_nav")).toBe(true);        // R(pi): tail-only
  expect(inMap(EXT_KIND_MAP, "heartbeat")).toBe(false);            // heartbeat rides core.heartbeat(), never a subscription map
});
```

\*If the `session_end` membership of EXTRA_PRODUCED feels wrong while implementing (it IS produced by SessionEnd hook + ext session_shutdown — both maps), tighten the set; the test must stay literal-honest, not padded to pass. EXTRA_PRODUCED exists for kinds whose producers are code paths, not map entries.

- [ ] **Step 2: Identity invariant test** (`test/identity.test.ts`):

```ts
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wrapRawCcHook } from "../src/api";
import { parseCcLine } from "../src/parsers/cc";
import { parseRegistry } from "../src/parsers/cc-registry";
import { normalizeCwd, newCounters } from "../src/parsers/identity";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");
const ccLines = readFileSync(join(FIX, "cc-transcript.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const assistant = ccLines.find((l) => l.type === "assistant")!;
const hookLines = readFileSync(join(FIX, "cc-hook-stdin.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

test("§4.2a cross-path invariant: push (hook) and tail (transcript) derive the SAME session_id", () => {
  const hook = hookLines.find((h) => h.hook_event_name === "PreToolUse")!;
  const wrapped = wrapRawCcHook({ ...hook, session_id: assistant.sessionId });
  const ident = { sessionId: assistant.sessionId, filePath: "f", agentId: null, parentAgentId: null, isSubagent: false };
  const tail = parseCcLine(assistant, ident, 0, newCounters()).find((d) => d.kind === "assistant_message")!;
  expect(wrapped.session_id).toBe(tail.session_id);
});

test("§4.2a: registry sessionId joins the transcript-derived session (pid→session join)", () => {
  const reg = parseRegistry(readFileSync(join(FIX, "cc-registry.json"), "utf8"))!;
  expect(reg.sessionId).toMatch(/^[0-9a-f]{8}-/);          // a real CC uuid, joinable to a <sid>.jsonl stem
});

test("normalizeCwd: case/separator/trailing-slash variants converge; leaf collisions don't", () => {
  const a = normalizeCwd("E:\\Workspace.Dev\\ProjA\\");
  expect(normalizeCwd("e:/Workspace.Dev/ProjA")).toBe(a);
  expect(normalizeCwd("E:\\Other\\ProjA")).not.toBe(a);     // leaf-only grouping would collide (§4.2a)
});

test("§4.2a row: subagent identity from path + meta, NOT the agent file stem", () => {
  const sub = { sessionId: "parent-uuid", filePath: "C:/p/parent-uuid/subagents/agent-abc.jsonl", agentId: "agent-abc", parentAgentId: null, isSubagent: true };
  const d = parseCcLine(assistant, sub, 0, newCounters())[0]!;
  expect(d.session_id).toBe("parent-uuid");
  expect(d.agent_id).toBe("agent-abc");
});
```

- [ ] **Step 3: Verify** — both files PASS; full suite + typecheck green.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "test(capture): §4.4 exhaustiveness + §4.2a identity invariants"`

---

### Task 15: wiring — onFlush chain, status/healthz, server boot, README (§2, §10.3, B9/B11)

**Files:** Modify `src/api.ts`, `src/server.ts`, `README.md`. No new tests beyond extending `test/api.test.ts` (status/healthz tailer block) — the modules were tested in isolation; this task is assembly + one end-to-end assertion.

- [ ] **Step 1: api.ts changes**

1. `export const HOOK_KIND_MAP` (done in Task 14) and **`export function stampCcCost`** (the tailer injects it as `stampCost` — §7 parity between cc route and cc tail).
2. `BuildOpts` additions:

```ts
  /** Plan 2: registry-fed liveness for derive (B9). Null-safe: absent → core behavior. */
  pidFresh?: (sessionId: string) => number | null;
  /** Plan 2: tailer stats for /api/status + /healthz; absent → zeros (core-only mode). */
  tailerStats?: () => { watched: number; lagMs: number | null; paused: boolean; overflow: number };
```

3. Construct `Derive` with `opts.pidFresh` (third ctor arg from Task 6).
4. onFlush chain — locate the existing `onFlush` wiring in `buildApp` (it calls derive + SSE). It becomes, in ORDER (maintain feeds tables the API reads; seq gaps need committed rows; derive recomputes; SSE last):

```ts
const seqTracker = new SeqTracker(db);
// inside the existing onFlush callback, FIRST:
maintainFromRows(db, r.rowids);        // B11
seqTracker.noteBatch(r.rowids);        // §6.4
// …existing derive.onInsert(r.sessionIds) + hub broadcast stay as-is, AFTER.
```

(The writer's onFlush is already exception-isolated — B8 — so a maintain bug cannot strand the queue; keep maintain/seq INSIDE that isolation, i.e. inside the same callback.)
5. `/api/status`: replace the stub `tailer: { watched: 0, lagMs: null, paused: false }` with `opts.tailerStats?.() ?? { watched: 0, lagMs: null, paused: false, overflow: 0 }`; add the new counters to the `counters` object: `parser_malformed_lines`, `parser_unmapped_lines`, `parser_oversize_lines`, `parser_identity_mismatch`, `tailer_file_errors` (all via the existing `counter()` helper — delete the hardcoded `parser_malformed_lines: 0` line).
6. `/healthz`: same `tailerStats` substitution.

- [ ] **Step 2: server.ts boot wiring**

After `buildApp` (which needs `pidFresh` — construct `Liveness` BEFORE buildApp):

```ts
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { Liveness } from "./liveness";
import { Tailer } from "./tail/tailer";
import { stampCcCost } from "./api";

const liveness = new Liveness();
// §3.3 zero-config: env override, else ~/.claude and ~/.pi/agent when present.
const claudeDir = cfg.claudeDir ?? (existsSync(join(homedir(), ".claude")) ? join(homedir(), ".claude") : null);
const piDir = cfg.piDir ?? (existsSync(join(homedir(), ".pi", "agent")) ? join(homedir(), ".pi", "agent") : null);
// buildApp gains: pidFresh: (sid) => liveness.pidFreshMs(sid, Date.now()), tailerStats: () => tailer?.stats() ?? {watched:0,lagMs:null,paused:false,overflow:0}
let tailer: Tailer | null = null;
if (claudeDir !== null || piDir !== null) {
  tailer = new Tailer({
    db, pipeline: app.ctx.pipeline, liveness, now: () => Date.now(),
    stampCost: (env) => stampCcCost(db, env),
    writerDepth: () => app.ctx.writer.depth(),
    cfg: { claudeDir, piDir, tailWindowDays: cfg.tailWindowDays, maxWatched: cfg.maxWatched, maxLineBytes: cfg.maxLineBytes },
  });
  void tailer.start();
  console.log(`argus tailer watching: cc=${claudeDir ?? "off"} pi=${piDir ?? "off"}`);
}
// doStop(): await tailer?.stop() FIRST (before writer.flushNow — the tailer feeds the writer)
```

NOTE the ordering trap: `tailerStats` is read lazily via closure (`() => tailer?.stats() …`), so buildApp can be called before the tailer exists.

- [ ] **Step 3: api.test.ts additions** — extend the existing status test:

```ts
// in the /api/status suite: build app with a fake tailerStats and assert passthrough
const app = buildApp(db, { ...baseOpts, tailerStats: () => ({ watched: 7, lagMs: 12, paused: false, overflow: 3 }) });
const body = await (await app.request("/api/status")).json();
expect(body.tailer).toEqual({ watched: 7, lagMs: 12, paused: false, overflow: 3 });
expect(body.counters).toHaveProperty("parser_malformed_lines");
expect(body.counters).toHaveProperty("parser_unmapped_lines");
expect(body.counters).toHaveProperty("parser_oversize_lines");
expect(body.counters).toHaveProperty("parser_identity_mismatch");
```

- [ ] **Step 4: README.md** — flip every `*(Plan 2/4 — not yet active)*` row that is NOW active (`ARGUS_TAIL_WINDOW_DAYS`, `ARGUS_MAX_WATCHED`, `ARGUS_MAX_LINE_BYTES`, `ARGUS_CLAUDE_DIR`, `ARGUS_PI_DIR`); document the zero-config default (`~/.claude` / `~/.pi/agent` when present); add an `## Integrations` section: shim install (`node integrations/cc/install-cc-hooks.mjs`), PI install, uninstall lifecycle note, and the G3 one-liner (always-exit-0 shim, contained extension). Update the Status section: "Plan 2 of 4 complete (capture plane)".

- [ ] **Step 5: Live smoke (manual, read-only)** — with the suite green:

```sh
bun run dev   # tailer starts against the REAL ~/.claude + ~/.pi/agent (read-only)
curl -s http://127.0.0.1:27487/api/status | bun -e "const s=await new Response(Bun.stdin.stream()).json();console.log(s.tailer, Object.keys(s.counters))"
curl -s "http://127.0.0.1:27487/api/sessions?limit=5"
```

Expected: `tailer.watched > 0`; real sessions appear (this very planning session among them) with `pid` set and plausible statuses; `/api/sessions/:id` for a session with subagents returns a non-empty `agents` array (B11 discharged). Paste the evidence into the task completion message. Anything that writes into `~\.claude`/`~\.pi` is an instant FAIL — the tailer opens read-only.

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat(capture): boot wiring — tailer, liveness, maintain, status surfaces (§2/§10.3)"`

---

### Task 16: Wrap — full verification + errata report

- [ ] **Step 1:** `bun test` (expect ~200+ tests, 0 fail) and `bun run typecheck` (0 errors). Fix anything red — this gate is absolute (CLAUDE.md: suite must stay green).
- [ ] **Step 2:** Re-run the Task 8 determinism test 3× consecutively (`bun test test/tailer.test.ts --rerun-each 3` if supported, else loop) — timing flakes in the tailer suite are Critical, not cosmetic.
- [ ] **Step 3:** Collect every FLAG reported during Tasks 0–15 into a single list for the controller (Appendix B fold-in): expected entries — offset-id path inclusion + uuid-shaping (T1), isMeta/model-line/api-error interpretations (T2), "meta end" has no file representation (T3), tail_rows bookkeeping table (T7), shim argv-URL override (T10), unhandledRejection blast radius (T11), marker-by-shape (T12), plus anything discovered during execution.
- [ ] **Step 4:** Tag: `git tag capture-v0.2` (after the final whole-repo review passes — the controller drives that per the build method; do not self-tag before review).
- [ ] **Step 5: Commit** any README/errata touch-ups — `git add -A && git commit -m "feat(capture): plan 2 wrap — capture plane complete"`.

---

## Self-review (done during planning)

**Spec coverage (§ → task):** §3.1 shim+installer → T10/T12 · §3.2 extension → T11/T13 · §3.3 tailer/reader/watch-set/line-cap/reread → T7/T8 · §3.4 liveness → T3/T6/T8 · §3.5 G3 matrix rows → T10 (shim timeout/crash), T11 (handler throw, unhandledRejection, load-failure is Status-side §6.1), T15 (caps stay ingest-side) · §4.2a identity matrix + fixtures → T0/T2/T3/T4/T14 · §4.3 pairing → T2/T4 (call_id) · §4.4 matrices + exhaustiveness → T2/T4/T11/T14 · §5.2 tailer backpressure tier → T8 · §5.3 tail ids/dedup/election interplay → T1/T2/T4 (B2 convergence) · §6.4 gap markers (tailer pause, seq holes; restart gaps already core) → T8/T9 · §7 cc tail cost-stamp + pi reported → T4/T8/T15 · §10.3 env → core config already had them; activated T15 · §12.13 installer contract → T12/T13 · B1 → T2 (keyed payloads; redaction identity already core-pinned) · B2 → T4/T11 · B9 → T1/T6/T8 (chunked ingest, pidFreshMs, determinism test) · B11 → T5/T8 (bounded watch-set, agents/tasks maintenance) · B13/§8.1 untouched (no new routes; ingest paths reuse existing classes).
**Deliberately deferred:** §12.12 native-http behavioral test (design defers it; `--http` stays opt-in — T12 supports writing http entries only), `.bat` wrappers + verify.bat tiers + Docker mounts (Plan 4), UI surfacing of gaps/counters (Plan 3), B4-noted `stop/turn_end` idle-bound question (explicitly open in the design).
**Known seams the implementer must probe (named in-task):** status.ts zero-event×fresh-liveness conflict (T6), chokidar v4 add/unwatch semantics (T8), bun:sqlite json_each binding (T9), reader chunk-boundary/CRLF off-by-ones (T7).
**Type consistency:** `FileIdentity` defined once (T2's identity.ts) and consumed by T2/T3/T4/T8 with the same shape; `TailerStats` shape matches BuildOpts.tailerStats and the /api/status assertion (T8/T15); `Liveness.pidFreshMs(sessionId, nowMs)` matches the `pidFresh` closure (T6/T15); `createArgusCore` deps match both the test fakes and the default-export wiring (T11); installer flow codes 0/2/3/4/5 used consistently (T12/T13).
**Placeholder scan:** the only intentionally-elided bodies are `computeInstall`/`computeUninstall`/`installFlow` internals (T12 Step 2) — their CONTRACTS are fully pinned by the failing tests in T12 Step 1 plus the sequence comment; everything else ships runnable code. No TBDs.
