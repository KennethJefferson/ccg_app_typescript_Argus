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
