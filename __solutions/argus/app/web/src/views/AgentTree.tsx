import type { AgentNode } from "../lib/tree";
import { buildAgentForest } from "../lib/tree";
import type { AgentRow } from "../lib/types";
import { fmtCost, fmtTokens } from "../lib/format";

const STATUS_COLOR: Record<string, string> = {
  working: "var(--color-working)", done: "var(--color-done)", error: "var(--color-error)",
};

function Node({ n, depth }: { n: AgentNode; depth: number }) {
  return (
    <div>
      <div className="flex items-center gap-2 py-0.5 font-mono text-[11px]" style={{ paddingLeft: depth * 16 }}>
        <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[n.agent.status ?? ""] ?? "oklch(0.5 0.01 265)" }} />
        <span className="text-[oklch(0.85_0.01_265)]">{n.agent.name ?? n.agent.agent_id.slice(0, 8)}</span>
        <span className="text-[oklch(0.5_0.01_265)]">{n.agent.type ?? ""}</span>
        {n.agent.current_tool && <span className="text-[oklch(0.6_0.01_265)]">→ {n.agent.current_tool}</span>}
        <span className="ml-auto text-[oklch(0.5_0.01_265)]">{fmtTokens(n.agent.tok_total)}t · {fmtCost(n.agent.cost_usd)}</span>
      </div>
      {n.children.map((c) => <Node key={c.agent.agent_id} n={c} depth={depth + 1} />)}
    </div>
  );
}

export function AgentTree({ agents }: { agents: AgentRow[] }) {
  const forest = buildAgentForest(agents);
  if (forest.length === 0) return <div className="p-4 font-mono text-[11px] text-[oklch(0.45_0.01_265)]">no subagents</div>;
  return <div className="p-2">{forest.map((n) => <Node key={n.agent.agent_id} n={n} depth={0} />)}</div>;
}
