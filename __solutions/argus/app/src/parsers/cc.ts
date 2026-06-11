import { tailEventId, tailOffsetEventId } from "../tail/ids";
import { leafDir, type FileIdentity, type ParseCounters } from "./identity";

/** §4.4 CC-tail column. Known-but-uninteresting types map to custom DELIBERATELY
 *  (they are not "unmapped"); genuinely unknown type strings also map to custom
 *  but bump the unmapped counter. `model` kept for forward-compat (§4.4 "mode/model line"). */
export const CC_LINE_KIND_MAP: Record<string, string> = {
  user: "user_prompt",
  assistant: "assistant_message",
  "ai-title": "custom",
  mode: "custom",
  "permission-mode": "custom",
  "last-prompt": "custom",
  "queue-operation": "custom",
  "file-history-snapshot": "custom",
  attachment: "custom",
  system: "custom",
  summary: "custom",
  model: "model_change",
};

type Draft = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function base(line: any, ident: FileIdentity, c: ParseCounters): Record<string, unknown> {
  // §4.2a: subagent files take identity from the path; main files cross-check line vs path.
  let sessionId = ident.sessionId;
  const lineSid = str(line.sessionId);
  if (!ident.isSubagent && lineSid !== "" && lineSid !== ident.sessionId) {
    c.identityMismatch++;
    sessionId = lineSid; // line's field wins (§4.2a)
  }
  const cwd = str(line.cwd);
  return {
    source: "cc",
    session_id: sessionId,
    agent_id: ident.agentId,
    parent_agent_id: ident.parentAgentId,
    seq: null,
    cwd,
    source_app: leafDir(cwd),
    ingest_path: "tail",
    ts: str(line.timestamp) || new Date(0).toISOString(), // uuid-less types lack timestamps; tailer overrides with file mtime
  };
}

/** One parsed JSON line → 0..n envelope drafts. Never throws. */
export function parseCcLine(line: unknown, ident: FileIdentity, byteOffset: number, c: ParseCounters): Draft[] {
  if (line === null || typeof line !== "object" || Array.isArray(line)) { c.malformed++; return []; }
  const l = line as any;
  const type = str(l.type);
  if (type === "") { c.malformed++; return []; }
  if (!Object.hasOwn(CC_LINE_KIND_MAP, type)) {
    c.unmapped++;
    const b = base(l, ident, c);
    return [{ ...b, kind: "custom", name: type, event_id: idFor(l, ident, byteOffset), payload: { ...l } }];
  }
  const b = base(l, ident, c);
  const out: Draft[] = [];

  if (type === "assistant") {
    const m = l.message ?? {};
    const u = m.usage ?? {};
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    out.push({
      ...b,
      kind: l.isApiErrorMessage === true ? "error" : "assistant_message",
      name: "",
      event_id: tailEventId("cc", b.session_id as string, str(l.uuid)),
      model: str(m.model) || null,
      provider: "anthropic",
      usage: { input: n(u.input_tokens), output: n(u.output_tokens), cache_read: n(u.cache_read_input_tokens), cache_write: n(u.cache_creation_input_tokens), cost_usd: null, cost_source: null },
      payload: { ...l }, // full line: payload.message.id is the natKey carrier (B1) — caps applied at ingest (§11.3)
    });
    for (const blk of Array.isArray(m.content) ? m.content : []) {
      if (blk?.type === "tool_use" && typeof blk.id === "string") {
        out.push({ ...b, kind: "tool_start", name: str(blk.name), event_id: tailEventId("cc", b.session_id as string, `${str(l.uuid)}:tu:${blk.id}`), payload: { call_id: blk.id, tool_name: str(blk.name), tool_input: blk.input ?? null, uuid: l.uuid } });
      }
    }
    return out;
  }

  if (type === "user") {
    const m = l.message ?? {};
    const blocks = Array.isArray(m.content) ? m.content : [];
    const toolResults = blocks.filter((x: any) => x?.type === "tool_result" && typeof x.tool_use_id === "string");
    for (const blk of toolResults) {
      out.push({ ...b, kind: "tool_end", name: "", event_id: tailEventId("cc", b.session_id as string, `${str(l.uuid)}:tr:${blk.tool_use_id}`), payload: { call_id: blk.tool_use_id, status: blk.is_error === true ? "error" : "ok", uuid: l.uuid } });
    }
    // FLAG: isMeta lines are injected context, not human prompts → skipped as user_prompt
    // (kept only if they carry tool_results above). Interpretation; report → Appendix B.
    if (l.isMeta !== true && toolResults.length === 0) {
      out.push({ ...b, kind: "user_prompt", name: "", event_id: tailEventId("cc", b.session_id as string, str(l.uuid)), payload: { ...l } });
    }
    return out;
  }

  // Remaining mapped types: single draft; uuid-bearing lines (attachment/system) use line uuid,
  // uuid-less use offset ids (tracked in tail_rows by the tailer for reread invalidation).
  out.push({ ...b, kind: CC_LINE_KIND_MAP[type]!, name: type, event_id: idFor(l, ident, byteOffset), payload: { ...l } });
  return out;
}

function idFor(l: any, ident: FileIdentity, byteOffset: number): string {
  const sid = str(l.sessionId) || ident.sessionId;
  return typeof l.uuid === "string" && l.uuid !== ""
    ? tailEventId("cc", sid, l.uuid)
    : tailOffsetEventId("cc", sid, ident.filePath, byteOffset);
}

/** True when the line used an offset-derived id (caller records it in tail_rows). */
export function usedOffsetId(line: unknown): boolean {
  const l = line as any;
  return !(l && typeof l === "object" && typeof l.uuid === "string" && l.uuid !== "");
}
