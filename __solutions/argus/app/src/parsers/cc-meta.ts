import { contentEventId } from "../tail/ids";

/** subagents/agent-<id>.meta.json → agent_start draft. Parent session = the PATH (§4.2a);
 *  meta carries {agentType, description, toolUseId} and NO end marker (verified 2.1.170) —
 *  agent_end stays push-only for CC tail. FLAG: §4.4's "meta end" cell has no file
 *  representation; report → Appendix B. */
export function parseAgentMeta(text: string, parentSessionId: string, agentId: string, mtimeIso: string): Record<string, unknown> | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (o === null || typeof o !== "object" || Array.isArray(o)) return null;
  return {
    source: "cc", session_id: parentSessionId, agent_id: agentId, kind: "agent_start",
    name: typeof o.description === "string" ? o.description : agentId,
    event_id: contentEventId("cc", parentSessionId, ["agent-meta", agentId]),
    ts: mtimeIso, ingest_path: "tail", seq: null,
    payload: { agent_id: agentId, agent_type: typeof o.agentType === "string" ? o.agentType : "", description: typeof o.description === "string" ? o.description : "", call_id: typeof o.toolUseId === "string" ? o.toolUseId : null },
  };
}
