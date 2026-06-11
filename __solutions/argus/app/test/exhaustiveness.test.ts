import { test, expect } from "bun:test";
import { KINDS } from "../src/types";
import { CC_LINE_KIND_MAP } from "../src/parsers/cc";
import { PI_LINE_KIND_MAP } from "../src/parsers/pi";
import { HOOK_KIND_MAP } from "../src/api";
import { EXT_KIND_MAP, SUBSCRIBED_EVENTS } from "../integrations/pi/argus-pi";

// §4.4: synthesized by the collector itself; no external producer BY DESIGN.
// NOTE: permission_decision IS produced by HOOK_KIND_MAP (PermissionDenied) — it is NOT
// synthesized-only. Only gap is genuinely map-absent and collector-synthesized.
const SYNTHESIZED = new Set(["gap"]);
// §4.4/K9: reserved pending verified payloads; never silently dropped (custom passthrough).
const RESERVED = new Set(["thinking"]);
// Producers that emit DERIVED kinds outside the four maps (only map-absent code paths):
// - error: parseCcLine isApiErrorMessage branch (cc.ts line ~68)
// - heartbeat: argus-pi core.heartbeat() call (argus-pi.ts line ~139)
// Omitted as map-redundant: task_update (HOOK: TaskCompleted), agent_start (EXT: before_agent_start/agent_start),
// session_start (PI+HOOK+EXT), session_end (HOOK+EXT), branch_nav (PI: message:branchSummary).
const EXTRA_PRODUCED = new Set([
  "error",      // parseCcLine: l.isApiErrorMessage === true → kind "error" (CC_LINE_KIND_MAP maps "assistant" → "assistant_message", not "error")
  "heartbeat",  // argus-pi core.heartbeat() → envelope("heartbeat", ...) — never subscribed via SUBSCRIBED_EVENTS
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
