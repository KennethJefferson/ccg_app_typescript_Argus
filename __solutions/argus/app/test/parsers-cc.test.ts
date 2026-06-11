import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCcLine, CC_LINE_KIND_MAP, usedOffsetId } from "../src/parsers/cc";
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
  // Augmented fixture guarantees a uuid-bearing assistant line with a tool_use block.
  const withTool = lines.find((l) => l.type === "assistant" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_use"))!;
  const drafts = parseCcLine(withTool, ident, 0, newCounters());
  const block = withTool.message.content.find((b: any) => b.type === "tool_use");
  const ts = drafts.find((d) => d.kind === "tool_start")!;
  expect((ts.payload as any).call_id).toBe(block.id);
  expect(ts.name).toBe(block.name);
  expect(ts.event_id).toBe(tailEventId("cc", sid, `${withTool.uuid}:tu:${block.id}`));
  expect((ts.payload as any).tool_input).toEqual(block.input);   // §4.3: input carried through
  expect(usedOffsetId(withTool)).toBe(false);                    // uuid-bearing → not an offset id
});

test("user line → user_prompt; tool_result blocks → tool_end with status", () => {
  const user = byType("user");
  const drafts = parseCcLine(user, ident, 0, newCounters());
  if (user.isMeta === true) expect(drafts.find((d) => d.kind === "user_prompt")).toBeUndefined();
  else expect(drafts.find((d) => d.kind === "user_prompt")).toBeDefined();
  const withResult = lines.find((l) => l.type === "user" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_result"))!;
  expect(withResult).toBeDefined();                  // augmented fixture guarantees it
  const d2 = parseCcLine(withResult, ident, 0, newCounters());
  const te = d2.find((d) => d.kind === "tool_end")!;
  const blk = withResult.message.content.find((b: any) => b.type === "tool_result");
  expect((te.payload as any).call_id).toBe(blk.tool_use_id);
  expect((te.payload as any).status).toBe("ok");     // is_error false → ok
});

test("user_prompt positive path: a non-meta plain user line emits user_prompt (keyed)", () => {
  // Pins the positive branch independent of which fixture user line is first (the fixture's
  // first user line is isMeta). Synthetic but shaped exactly like a real CC user line.
  const synthetic = { type: "user", isMeta: false, uuid: "11111111-1111-4111-a111-111111111111",
    sessionId: sid, cwd: "E:/proj", timestamp: "2026-06-10T01:00:00.000Z",
    message: { role: "user", content: "do the thing" } };
  const drafts = parseCcLine(synthetic, ident, 0, newCounters());
  const up = drafts.find((d) => d.kind === "user_prompt")!;
  expect(up).toBeDefined();
  const env = EnvelopeSchema.parse(up);
  expect(env.event_id).toBe(tailEventId("cc", sid, synthetic.uuid));
  expect(env.ingest_path).toBe("tail");
  expect(drafts.find((d) => d.kind === "tool_end")).toBeUndefined(); // no tool_results → no tool_end
});

test("§4.3 call_id pairing closes across the two real lines", () => {
  const withTool = lines.find((l) => l.type === "assistant" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_use"))!;
  const withResult = lines.find((l) => l.type === "user" && Array.isArray(l.message?.content) && l.message.content.some((b: any) => b.type === "tool_result"))!;
  const startCallId = (parseCcLine(withTool, ident, 0, newCounters()).find((d) => d.kind === "tool_start")!.payload as any).call_id;
  const endCallId = (parseCcLine(withResult, ident, 0, newCounters()).find((d) => d.kind === "tool_end")!.payload as any).call_id;
  expect(startCallId).toBe(endCallId);                                 // start ↔ end pair
  expect(startCallId).toBe("toolu_01M5KJTUm5uYHqFAo1A5WCuv");          // the real call_id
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
