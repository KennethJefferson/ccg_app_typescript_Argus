/** ARGUS PI extension (§3.2). In-process; G3 containment; type-only imports (erased).
 *  All host targets hardcode 127.0.0.1 — never localhost (§2 IPv6 incident class). */
import { createHash } from "node:crypto";
import type { PiExtensionAPI, PiExtensionContext } from "./pi-types.d.ts";

const INGEST = "http://127.0.0.1:27487/api/ingest/pi";
const HEALTH = "http://127.0.0.1:27487/healthz";

/** §4.4 PI-ext column (canonical; the exhaustiveness test imports this). */
export const EXT_KIND_MAP: Record<string, string> = {
  session_start: "session_start",
  session_shutdown: "session_end",
  before_agent_start: "agent_start",
  agent_start: "agent_start",
  agent_end: "agent_end",
  turn_start: "turn_start",
  turn_end: "turn_end",
  message_end: "assistant_message",
  tool_call: "tool_start",
  tool_result: "tool_end",
  model_select: "model_change",
  session_compact: "compaction",
};
export const SUBSCRIBED_EVENTS = Object.keys(EXT_KIND_MAP); // message_update DELIBERATELY absent (§3.2)

interface CoreDeps {
  post: (url: string, body: unknown) => Promise<void>;
  now: () => number;
  batchMax: number; batchMs: number; ringMax: number;
  onStatus?: (text: string | undefined) => void;
}

export function createArgusCore(d: CoreDeps) {
  let seq = 0;
  let queue: Record<string, unknown>[] = [];
  let ring: Record<string, unknown>[] = [];
  let handlerErrors = 0;
  let rejections = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;   // single-flight: the running flush
  let rerun = false;                           // a flush was requested mid-flight

  const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
  const iso = () => new Date(d.now()).toISOString();
  const leaf = (p: string) => { const a = p.split(/[/\\]+/).filter(Boolean); return a[a.length - 1] ?? ""; };

  function envelope(kind: string, ctx: PiExtensionContext, name: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { source: "pi", session_id: ctx.sessionManager.getSessionId(), seq: ++seq, ts: iso(), kind, name,
      cwd: ctx.cwd ?? "", source_app: leaf(ctx.cwd ?? ""), ingest_path: "ext", payload, ...extra };
  }

  function push(e: Record<string, unknown>): void {
    queue.push(e);
    if (queue.length >= d.batchMax) void flush();
    else if (timer === null) { timer = setTimeout(() => void flush(), d.batchMs); (timer as any).unref?.(); }
  }

  /** Single-flight, order-preserving. Drains ring+queue in ≤batchMax POSTs. On a failed chunk
   *  ALL not-yet-sent events (the failed chunk + remainder + anything queued during the await,
   *  in that age order) are parked in the ring and trimmed to the newest ringMax (drop-oldest,
   *  §3.2 / DESIGN §line84); POSTing stops until the next tick/recovery. Re-entrant calls (the
   *  50-cap trigger fires mid-await) share the in-flight promise and force one more drain pass,
   *  so a single `await flush()` settles the whole backlog. */
  function flush(): Promise<void> {
    if (inflight) { rerun = true; return inflight; }
    inflight = (async () => {
      try {
        do {
          rerun = false;
          if (timer !== null) { clearTimeout(timer); timer = null; }
          const batch = [...ring, ...queue];
          ring = []; queue = [];
          if (batch.length === 0) continue;
          let sent = 0;
          try {
            // ≤batchMax per POST; everything beyond rides the next chunk
            for (; sent < batch.length; sent += d.batchMax) await d.post(INGEST, { events: batch.slice(sent, sent + d.batchMax) });
            d.onStatus?.("◉ argus");
          } catch {
            // unsent + whatever arrived during the await; failed chunk is oldest → goes first
            ring = [...batch.slice(sent), ...queue].slice(-d.ringMax);   // drop-oldest
            queue = [];
            d.onStatus?.(undefined);
            return;                                                       // stop; retry next tick/recovery
          }
        } while (rerun || queue.length > 0);
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  function handleInner(event: string, ev: any, ctx: PiExtensionContext): void {
    if (event === "session_start") { seq = 0; push(envelope("session_start", ctx, String(ev?.reason ?? ""), { reason: ev?.reason })); return; }
    if (event === "session_shutdown") { push(envelope("session_end", ctx, String(ev?.reason ?? ""), { reason: ev?.reason })); void flush(); return; }
    if (event === "before_agent_start") {
      let sp = ""; try { sp = ctx.getSystemPrompt(); } catch {}
      push(envelope("agent_start", ctx, "before_agent_start", {
        system_prompt_sha256: sha256(sp), system_prompt_bytes: Buffer.byteLength(sp, "utf8"),
        model: ctx.model?.id ?? null,                       // names/hashes only — NEVER bodies (§3.2/§11.3)
      }, { model: ctx.model?.id ?? null, provider: ctx.model?.provider ?? null }));
      return;
    }
    if (event === "message_end") {
      const m = ev?.message;
      if (!m || m.role !== "assistant") return;             // assistant only (§3.2)
      const u = m.usage ?? {};
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      const cost = u?.cost && typeof u.cost.total === "number" ? u.cost.total : null;
      push(envelope("assistant_message", ctx, "", {
        // B2 ★: responseId top-level so push and tail resolve the SAME natKey chain member.
        // The natKey chain (responseId → message.id → id) is effectively single-member here:
        // PI 0.78.1 assistant messages carry NO message.id, and responseId is the canonical
        // PI identity (Appendix B items 1/14). A responseId-less assistant_message would key
        // null — but PI never emits one, so this is the complete key in practice.
        ...(typeof m.responseId === "string" || typeof m.responseId === "number" ? { responseId: m.responseId } : {}),
        stopReason: m.stopReason ?? null, model: m.model ?? null,
      }, {
        model: m.model ?? null, provider: m.provider ?? null,
        usage: { input: n(u.input), output: n(u.output), cache_read: n(u.cacheRead), cache_write: n(u.cacheWrite), cost_usd: cost, cost_source: cost !== null ? "reported" : null },
      }));
      return;
    }
    if (event === "tool_call") { push(envelope("tool_start", ctx, String(ev?.toolName ?? ev?.type ?? "tool"), { call_id: ev?.toolCallId ?? null, args_summary: undefined })); return; }
    if (event === "tool_result") { push(envelope("tool_end", ctx, String(ev?.toolName ?? ""), { call_id: ev?.toolCallId ?? null, status: ev?.isError === true ? "error" : "ok" })); return; }
    if (event === "model_select") { push(envelope("model_change", ctx, String(ev?.model?.id ?? ""), { previous: ev?.previousModel?.id ?? null }, { model: ev?.model?.id ?? null, provider: ev?.model?.provider ?? null })); return; }
    if (event === "session_compact") { push(envelope("compaction", ctx, "session_compact", { fromExtension: ev?.fromExtension ?? null })); return; }
    push(envelope(EXT_KIND_MAP[event] ?? "custom", ctx, event, {}));
  }

  return {
    /** G3: every entry is try/caught — a poisoned event can never escape into PI. */
    handle(event: string, ev: unknown, ctx: PiExtensionContext): void {
      try { handleInner(event, ev, ctx); } catch { handlerErrors++; }
    },
    flushNow: flush,
    noteRejection(): void { rejections++; },
    heartbeat(ctx: PiExtensionContext): void { try { push(envelope("heartbeat", ctx, "hb", {})); } catch { handlerErrors++; } },
    stats: () => ({ queued: queue.length, buffered: ring.length, handlerErrors, rejections, seq }),
  };
}

export default function (pi: PiExtensionAPI) {
  const core = createArgusCore({
    post: async (url, body) => {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(2_000) });
      if (!r.ok && r.status !== 503) throw new Error(String(r.status)); // 503 backpressure = drop-and-continue (§5.2)
    },
    now: () => Date.now(), batchMax: 50, batchMs: 500, ringMax: 500,
  });

  let hbTimer: ReturnType<typeof setInterval> | null = null;
  let statusCtx: PiExtensionContext | null = null;

  // §3.5 named residual: a process-wide guard; counts and swallows escaped rejections.
  // Registered once, additive — never removes other listeners.
  process.on("unhandledRejection", () => { core.noteRejection(); });

  for (const event of SUBSCRIBED_EVENTS) {
    pi.on(event, (ev: unknown, ctx: PiExtensionContext) => {
      statusCtx = ctx;
      if (event === "session_start") {
        try { ctx.ui.setStatus("argus", "◉ argus"); } catch {}
        fetch(HEALTH, { signal: AbortSignal.timeout(3_000) }).catch(() => { try { ctx.ui.setStatus("argus", undefined); } catch {} });
        if (hbTimer === null) { hbTimer = setInterval(() => { if (statusCtx) core.heartbeat(statusCtx); }, 30_000); (hbTimer as any).unref?.(); }
      }
      core.handle(event, ev, ctx);
      if (event === "session_shutdown" && hbTimer !== null) { clearInterval(hbTimer); hbTimer = null; }
    });
  }
}
