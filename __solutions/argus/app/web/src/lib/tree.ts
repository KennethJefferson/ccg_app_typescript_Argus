import type { AgentRow } from "./types";

export interface AgentNode { agent: AgentRow; children: AgentNode[]; }

/** Build a forest from flat agent rows via parent_agent_id.
 *  - Orphans (parent absent) become roots — nothing is dropped.
 *  - Cycle-safe: if a node's parent-chain loops back to itself, it's treated as
 *    a root rather than linked (which would create an unwalkable cycle).
 *  - A node is linked under its parent only when that parent is itself reachable
 *    from a real root (not via the node being linked) — so a 2-cycle surfaces
 *    BOTH nodes as roots, walkable, no infinite loop. */
export function buildAgentForest(rows: AgentRow[]): AgentNode[] {
  const nodes = new Map<string, AgentNode>();
  for (const r of rows) nodes.set(r.agent_id, { agent: r, children: [] });

  // Determine each node's effective parent id, treating a missing parent or a
  // cyclic chain as "no parent" (→ root).
  const parentOf = new Map<string, string | null>();
  for (const r of rows) {
    const pid = r.parent_agent_id;
    if (!pid || !nodes.has(pid)) { parentOf.set(r.agent_id, null); continue; }
    // Walk up from pid; if we return to r.agent_id, it's a cycle → root.
    let cur: string | null = pid;
    const seen = new Set<string>([r.agent_id]);
    let cyclic = false;
    while (cur && nodes.has(cur)) {
      if (seen.has(cur)) { cyclic = true; break; }
      seen.add(cur);
      cur = nodes.get(cur)!.agent.parent_agent_id ?? null;
    }
    parentOf.set(r.agent_id, cyclic ? null : pid);
  }

  const roots: AgentNode[] = [];
  for (const r of rows) {
    const node = nodes.get(r.agent_id)!;
    const pid = parentOf.get(r.agent_id) ?? null;
    if (pid === null) roots.push(node);
    else nodes.get(pid)!.children.push(node);
  }
  return roots;
}
