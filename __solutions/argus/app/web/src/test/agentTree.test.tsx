import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgentTree } from "../views/AgentTree";
import type { AgentRow } from "../lib/types";

const a = (id: string, parent: string | null): AgentRow =>
  ({ agent_id: id, session_id: "s", type: "subagent", name: id, parent_agent_id: parent,
     status: "done", current_tool: null, started_at: null, ended_at: null, tok_total: null, cost_usd: null });

describe("AgentTree render (recursion + depth indent)", () => {
  test("renders nested names and indents children deeper than their parent", () => {
    render(<AgentTree agents={[a("root", null), a("child", "root")]} />);
    // Both names render → recursion descended into children.
    const rootName = screen.getByText("root");
    const childName = screen.getByText("child");
    expect(rootName).toBeInTheDocument();
    expect(childName).toBeInTheDocument();
    // The name span sits inside the row div that carries the depth paddingLeft.
    const rootRow = rootName.parentElement!;
    const childRow = childName.parentElement!;
    const pl = (el: HTMLElement): number => parseFloat(el.style.paddingLeft || "0");
    expect(pl(rootRow)).toBe(0);        // depth 0 → 0px
    expect(pl(childRow)).toBe(16);      // depth 1 → 16px
    expect(pl(childRow)).toBeGreaterThan(pl(rootRow));
  });

  test("empty agent list shows the 'no subagents' empty state", () => {
    render(<AgentTree agents={[]} />);
    expect(screen.getByText(/no subagents/i)).toBeInTheDocument();
  });
});
