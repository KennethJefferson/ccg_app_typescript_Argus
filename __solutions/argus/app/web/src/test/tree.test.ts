import { describe, test, expect } from "vitest";
import { buildAgentForest } from "../lib/tree";
import type { AgentRow } from "../lib/types";

const a = (id: string, parent: string | null): AgentRow =>
  ({ agent_id: id, session_id: "s", type: "subagent", name: id, parent_agent_id: parent,
     status: "done", current_tool: null, started_at: null, ended_at: null, tok_total: null, cost_usd: null });

describe("agent forest", () => {
  test("nests children under parents", () => {
    const f = buildAgentForest([a("root", null), a("child", "root"), a("grand", "child")]);
    expect(f.length).toBe(1);
    expect(f[0]!.agent.agent_id).toBe("root");
    expect(f[0]!.children[0]!.agent.agent_id).toBe("child");
    expect(f[0]!.children[0]!.children[0]!.agent.agent_id).toBe("grand");
  });
  test("orphans (missing parent) surface at root, not dropped", () => {
    const f = buildAgentForest([a("orphan", "ghost")]);
    expect(f.length).toBe(1);
    expect(f[0]!.agent.agent_id).toBe("orphan");
  });
  test("a cycle does not infinite-loop and surfaces both nodes (defensive)", () => {
    const f = buildAgentForest([a("x", "y"), a("y", "x")]);
    const ids = new Set<string>();
    const walk = (n: any) => { if (ids.has(n.agent.agent_id)) return; ids.add(n.agent.agent_id); n.children.forEach(walk); };
    f.forEach(walk);
    expect(ids.has("x") && ids.has("y")).toBe(true);
  });
});
