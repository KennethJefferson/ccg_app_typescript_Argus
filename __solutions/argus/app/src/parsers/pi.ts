import { tailEventId, contentEventId } from "../tail/ids";
import { leafDir, type FileIdentity, type ParseCounters } from "./identity";

/** §4.4 PI-tail column. branchSummary/compactionSummary/custom/bashExecution are
 *  K9-speculative (none observed on this machine, PI 0.78.1) — mapped, never dropped. */
export const PI_LINE_KIND_MAP: Record<string, string> = {
  session: "session_start",
  model_change: "model_change",
  thinking_level_change: "custom",
  "message:user": "user_prompt",
  "message:assistant": "assistant_message",
  "message:toolResult": "tool_end",
  "message:custom": "custom",
  "message:branchSummary": "branch_nav",
  "message:compactionSummary": "compaction",
  "message:bashExecution": "custom",
};

type Draft = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parsePiLine(line: unknown, ident: FileIdentity, c: ParseCounters): Draft[] {
  if (line === null || typeof line !== "object" || Array.isArray(line)) { c.malformed++; return []; }
  const l = line as any;
  const type = str(l.type);
  if (type === "") { c.malformed++; return []; }
  const key = type === "message" ? `message:${str(l.message?.role) || "custom"}` : type;
  const sid = ident.sessionId;
  const b: Draft = {
    source: "pi", session_id: sid, agent_id: l.agentId ?? ident.agentId ?? null,
    parent_agent_id: l.parentAgentId ?? ident.parentAgentId ?? null,
    seq: null, ingest_path: "tail", ts: str(l.timestamp) || str(l.message?.timestamp) || new Date(0).toISOString(),
    cwd: "", source_app: "",
  };
  const eid = typeof l.id === "string" && l.id !== "" ? tailEventId("pi", sid, l.id) : contentEventId("pi", sid, [key, str(l.timestamp)]);

  if (!Object.hasOwn(PI_LINE_KIND_MAP, key)) {
    c.unmapped++;
    return [{ ...b, kind: "custom", name: key, event_id: eid, payload: { ...l } }];
  }

  if (key === "session") {
    const cwd = str(l.cwd);
    return [{ ...b, kind: "session_start", name: "session", cwd, source_app: leafDir(cwd), event_id: contentEventId("pi", sid, ["session-header"]), payload: { ...l } }];
  }

  if (key === "message:assistant") {
    const m = l.message ?? {};
    const u = m.usage ?? {};
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const cost = u.cost && typeof u.cost === "object" && typeof u.cost.total === "number" ? u.cost.total : null;
    const out: Draft[] = [{
      ...b, kind: "assistant_message", name: "",
      event_id: tailEventId("pi", sid, str(l.id)),
      model: str(m.model) || null, provider: str(m.provider) || null,
      usage: { input: n(u.input), output: n(u.output), cache_read: n(u.cacheRead), cache_write: n(u.cacheWrite), cost_usd: cost, cost_source: cost !== null ? "reported" : null },
      // B2 ★: hoist message.responseId to payload top level so natKeyOf(tail) === natKeyOf(push).
      payload: { ...l, ...(typeof m.responseId === "string" || typeof m.responseId === "number" ? { responseId: m.responseId } : {}) },
    }];
    for (const blk of Array.isArray(m.content) ? m.content : []) {
      if (blk?.type === "toolCall" && typeof blk.id === "string") {
        out.push({ ...b, kind: "tool_start", name: str(blk.name), event_id: tailEventId("pi", sid, `${str(l.id)}:tc:${blk.id}`), payload: { call_id: blk.id, tool_name: str(blk.name), arguments: blk.arguments ?? null } });
      }
    }
    return out;
  }

  if (key === "message:toolResult") {
    const m = l.message ?? {};
    return [{ ...b, kind: "tool_end", name: str(m.toolName), event_id: eid, payload: { ...l, call_id: str(m.toolCallId), status: m.isError === true ? "error" : "ok" } }];
  }

  if (key === "model_change") {
    return [{ ...b, kind: "model_change", name: str(l.modelId), event_id: eid, model: str(l.modelId) || null, provider: str(l.provider) || null, payload: { ...l } }];
  }

  return [{ ...b, kind: PI_LINE_KIND_MAP[key]!, name: key, event_id: eid, payload: { ...l } }];
}
