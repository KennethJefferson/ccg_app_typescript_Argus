/** §6.1 session status machine: TOTAL pure derivation over logically-ordered
 *  history + liveness. Priority: needs_you > error > working > idle > done > unknown.
 *  No I/O, no Date.now() — caller supplies nowMs. */
import { ACTIVITY_KINDS, type Kind, type SessionStatus } from "./types";
import { logicalCompare } from "./order";

export interface ViewEvent {
  kind: string; ts: string; seq: number | null; received_at: string;
  call_id?: string | null; status?: string | null; name?: string;
}
export interface SessionView {
  events: ViewEvent[];                       // any order; deriveStatus sorts logically
  liveness: { pidFreshMs: number | null; heartbeatFreshMs: number | null };
  endedSeen: boolean;
}
export interface StatusResult {
  status: SessionStatus; inferred: boolean;
  attentionSinceTs: string | null; staleAttention: boolean;
}

const PID_FRESH = 10_000, HB_FRESH = 60_000, ACT_WIN = 60_000, DONE_SIL = 5 * 60_000,
      INFER_WAIT = 5_000, ERR_WIN = 60_000, ERR_N = 3, STALE_ATTN = 30 * 60_000;
const NOTIF_ATTN = new Set(["permission_prompt", "idle_prompt", "elicitation_dialog"]);
const RESOLVER_KINDS = new Set(["user_prompt", "assistant_message", "tool_start"]);
const TERMINAL_KINDS = new Set(["session_end", "agent_end"]);

export function deriveStatus(v: SessionView, nowMs: number): StatusResult {
  const evs = [...v.events].sort(logicalCompare);
  const ageMs = (e: ViewEvent) => nowMs - Date.parse(e.ts);
  const lastActivity = evs.findLast(e => ACTIVITY_KINDS.has(e.kind as Kind));
  const alive = (v.liveness.pidFreshMs != null && v.liveness.pidFreshMs < PID_FRESH)
             || (v.liveness.heartbeatFreshMs != null && v.liveness.heartbeatFreshMs < HB_FRESH);

  // needs_you (confirmed): an attention event is unresolved if NO LATER (logical order)
  // resolver exists. Resolvers: same-call_id tool_end/permission_decision, or any
  // user_prompt/assistant_message/tool_start (implicit clear).
  let attn: ViewEvent | null = null, inferred = false;
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i]!;
    const isPerm = e.kind === "permission_request";
    const isNotif = e.kind === "notification" && NOTIF_ATTN.has(e.name ?? "");
    if (!isPerm && !isNotif) continue;
    const resolved = evs.some((s, j) => j > i && (
      (isPerm && (s.kind === "tool_end" || s.kind === "permission_decision") && s.call_id != null && s.call_id === e.call_id) ||
      RESOLVER_KINDS.has(s.kind)));
    if (!resolved) attn ??= e;                // keep the FIRST unresolved = oldest wait (fleet sorts oldest-first)
  }
  // §6.4: deliberately path-agnostic — inferred attention applies whenever push signals are missing (hooks-up-but-collector-down included)
  if (!attn && lastActivity?.kind === "tool_start" && ageMs(lastActivity) >= INFER_WAIT) {
    const i = evs.indexOf(lastActivity);
    const ended = evs.some((s, j) => j > i && s.kind === "tool_end" && s.call_id != null && s.call_id === lastActivity.call_id);
    if (!ended) { attn = lastActivity; inferred = true; }
  }
  if (attn) return { status: "needs_you", inferred,
    attentionSinceTs: attn.ts, staleAttention: ageMs(attn) > STALE_ATTN };

  // error condition (§6.1): terminal API-error event (kind "error" — unwindowed;
  // priority error > done is deliberate: an errored-out session surfaces as error,
  // not done) OR burst of ≥3 tool_end errors within window. Either is sticky until
  // a LATER successful activity (ACTIVITY_KIND that is neither an error kind nor an
  // error tool_end).
  const successAfter = (i: number) => evs.some((s, j) => j > i &&
    ACTIVITY_KINDS.has(s.kind as Kind) && s.kind !== "error" && !(s.kind === "tool_end" && s.status === "error"));
  const lastApiErr = evs.findLastIndex(e => e.kind === "error");
  const burst = evs.filter(e => e.kind === "tool_end" && e.status === "error" && ageMs(e) <= ERR_WIN);
  const burstLastIdx = burst.length >= ERR_N ? evs.indexOf(burst[burst.length - 1]!) : -1;
  if ((lastApiErr !== -1 && !successAfter(lastApiErr)) || (burstLastIdx !== -1 && !successAfter(burstLastIdx)))
    return out("error");

  const silence = lastActivity ? ageMs(lastActivity) : Infinity;
  // terminal events are tombstones, not work: they never pin "working", but activity
  // logically AFTER an end event still wins over done (priority working > done)
  if (lastActivity && silence <= ACT_WIN && !TERMINAL_KINDS.has(lastActivity.kind)) return out("working");
  if (v.endedSeen) return out("done");
  if (alive && silence > ACT_WIN) return out("idle");
  if (lastActivity && (lastActivity.kind === "stop" || lastActivity.kind === "turn_end") && silence > ACT_WIN) return out("idle");
  // Zero-event views resolve to done via the Infinity-silence branch — realistic
  // producers are pruned-ancient sessions (done is right) and registry-only live
  // sessions (alive → idle). Pinned by fixture.
  if (!alive && silence > DONE_SIL) return out("done");
  return out("unknown");

  function out(status: SessionStatus): StatusResult {
    return { status, inferred: false, attentionSinceTs: null, staleAttention: false };
  }
}
