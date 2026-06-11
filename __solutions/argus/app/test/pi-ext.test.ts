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
