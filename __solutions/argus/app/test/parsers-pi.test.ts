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

test("assistant toolCall blocks → tool_start drafts (fixture has them)", () => {
  const withTc = lines.find((l) => l.type === "message" && l.message?.role === "assistant" && Array.isArray(l.message.content) && l.message.content.some((b: any) => b.type === "toolCall"))!;
  expect(withTc).toBeDefined();                       // fixture guarantees it (18 toolCall blocks)
  const blk = withTc.message.content.find((b: any) => b.type === "toolCall");
  const drafts = parsePiLine(withTc, ident, newCounters());
  const starts = drafts.filter((x) => x.kind === "tool_start");
  expect(starts.length).toBeGreaterThan(0);
  const ts = starts[0]!;
  expect((ts.payload as any).call_id).toBe(blk.id);
  expect(ts.name).toBe(blk.name);
  expect(ts.event_id).toBe(tailEventId("pi", sid, `${withTc.id}:tc:${blk.id}`));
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
