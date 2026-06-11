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
