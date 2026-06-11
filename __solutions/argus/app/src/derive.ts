/** §6.2/§6.3 Derive engine: builds SessionViews, applies the pure status machine,
 *  maintains session rollups (ELECTED rows only) + context gauge, bumps
 *  session_version on change only. One transaction per recompute call. */
import type { ArgusDb } from "./db";
import { deriveStatus, type SessionView, type ViewEvent } from "./status";

export interface SessionDelta {
  session_id: string;
  status: string;
  session_version: number;
}

/** Fields that, when changed, trigger a session_version bump.
 *  Identity (source_app/cwd) participates: a session gaining identity is a visible
 *  change for SSE clients. Identity compares EFFECTIVE (post-COALESCE) values, so
 *  events lacking identity never churn the version against an already-set row. */
interface VersionKey {
  status: string | null;
  attention_since: string | null;
  attention_inferred: number;
  tok_in: number;
  tok_out: number;
  tok_cache_r: number;
  tok_cache_w: number;
  cost_usd: number;
  context_pct: number | null;
  model_last: string | null;
  last_event_at: string | null;
  source_app: string | null;
  cwd: string | null;
}

const DEFAULT_WINDOW = 200_000;
const MILLION_WINDOW = 1_000_000;

export class Derive {
  constructor(private db: ArgusDb, private now: () => number, private pidFresh?: (sessionId: string) => number | null) {}

  /** Recompute sessions for the given ids. No-op when ids is empty. */
  onInsert(sessionIds: string[]): SessionDelta[] {
    if (sessionIds.length === 0) return [];
    const unique = [...new Set(sessionIds)];
    const deltas: SessionDelta[] = [];
    for (const id of unique) {
      const d = this.recompute(id);
      if (d !== null) deltas.push(d);
    }
    return deltas;
  }

  /** Recompute all non-done sessions + any orphaned event session_ids. */
  sweep(): SessionDelta[] {
    const ids = new Set<string>();

    // All sessions that aren't done (error is intentionally NOT done — keep recomputing)
    const active = this.db.raw
      .query<{ session_id: string }, []>(
        "SELECT session_id FROM sessions WHERE status != 'done'"
      )
      .all();
    for (const r of active) ids.add(r.session_id);

    // Orphaned sessions: events exist but no sessions row yet
    const orphaned = this.db.raw
      .query<{ session_id: string }, []>(
        "SELECT DISTINCT session_id FROM events WHERE session_id NOT IN (SELECT session_id FROM sessions)"
      )
      .all();
    for (const r of orphaned) ids.add(r.session_id);

    const deltas: SessionDelta[] = [];
    for (const id of ids) {
      const d = this.recompute(id);
      if (d !== null) deltas.push(d);
    }
    return deltas;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private buildView(sessionId: string): SessionView {
    // Last 200 events (DESC by id → then reverse), selecting fields deriveStatus needs.
    // "status" aliases payload status to avoid collision with the sessions column name.
    const rows = this.db.raw
      .query<ViewEvent & { evt_status: string | null }, [string]>(
        `SELECT kind, ts, seq, received_at,
                json_extract(payload, '$.call_id') AS call_id,
                json_extract(payload, '$.status') AS evt_status,
                name
         FROM events
         WHERE session_id = ?
         ORDER BY id DESC
         LIMIT 200`
      )
      .all(sessionId);

    // Map evt_status → status field that ViewEvent expects, then reverse to chronological order
    const events: ViewEvent[] = rows
      .map((r) => ({
        kind: r.kind,
        ts: r.ts,
        seq: r.seq,
        received_at: r.received_at,
        call_id: r.call_id,
        status: r.evt_status,
        name: r.name,
      }))
      .reverse();

    // heartbeatFreshMs: age of the newest heartbeat event, or null if none
    const hbRow = this.db.raw
      .query<{ ts: string }, [string]>(
        "SELECT ts FROM events WHERE session_id = ? AND kind = 'heartbeat' ORDER BY id DESC LIMIT 1"
      )
      .get(sessionId);
    const heartbeatFreshMs =
      hbRow != null ? this.now() - Date.parse(hbRow.ts) : null;

    // endedSeen: a session_end event exists for this session
    const endedRow = this.db.raw
      .query<{ found: number }, [string]>(
        "SELECT 1 AS found FROM events WHERE session_id = ? AND kind = 'session_end' LIMIT 1"
      )
      .get(sessionId);

    return {
      events,
      liveness: { pidFreshMs: this.pidFresh?.(sessionId) ?? null, heartbeatFreshMs },
      endedSeen: endedRow != null,
    };
  }

  /** Core: read → compare → conditionally write → return delta or null. */
  private recompute(sessionId: string): SessionDelta | null {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();

    // Read the existing row (if any) before the transaction so we can compare.
    const existing = this.db.raw
      .query<any, [string]>(
        `SELECT status, attention_since, attention_inferred,
                tok_in, tok_out, tok_cache_r, tok_cache_w,
                cost_usd, context_pct, model_last, last_event_at,
                session_version, status_changed_at,
                source_app, cwd
         FROM sessions WHERE session_id = ?`
      )
      .get(sessionId);

    const view = this.buildView(sessionId);
    const result = deriveStatus(view, nowMs);

    // ---------------------------------------------------------------------------
    // Aggregate totals from ELECTED events only
    // ---------------------------------------------------------------------------
    const totals = this.db.raw
      .query<any, [string]>(
        `SELECT
           COALESCE(SUM(tok_in), 0)     AS ti,
           COALESCE(SUM(tok_out), 0)    AS to_,
           COALESCE(SUM(tok_cache_r), 0) AS tcr,
           COALESCE(SUM(tok_cache_w), 0) AS tcw,
           COALESCE(SUM(cost_usd), 0)   AS cost,
           SUM(CASE WHEN kind = 'tool_end' THEN 1 ELSE 0 END) AS tools,
           SUM(CASE WHEN kind = 'tool_end' AND json_extract(payload, '$.status') = 'error' THEN 1 ELSE 0 END) AS errs,
           SUM(CASE WHEN kind = 'compaction' THEN 1 ELSE 0 END) AS comps,
           MAX(ts) AS last_ts,
           MIN(ts) AS first_ts
         FROM events
         WHERE session_id = ? AND elected = 1`
      )
      .get(sessionId) as any;

    // ---------------------------------------------------------------------------
    // Context gauge (§6.2): latest elected assistant_message with usage > 0
    // ---------------------------------------------------------------------------
    const ctxRow = this.db.raw
      .query<any, [string]>(
        `SELECT tok_in, tok_cache_r, tok_cache_w, model
         FROM events
         WHERE session_id = ? AND elected = 1
           AND kind = 'assistant_message'
           AND (tok_in + tok_cache_r + tok_cache_w) > 0
         ORDER BY id DESC LIMIT 1`
      )
      .get(sessionId) as any;

    let contextUsed: number | null = null;
    let contextWindow: number | null = null;
    let contextPct: number | null = null;

    if (ctxRow != null) {
      contextUsed = ctxRow.tok_in + ctxRow.tok_cache_r + ctxRow.tok_cache_w;
    }

    // model_last: newest event (elected or not) with a non-null model
    const modelRow = this.db.raw
      .query<{ model: string }, [string]>(
        `SELECT model FROM events WHERE session_id = ? AND model IS NOT NULL ORDER BY id DESC LIMIT 1`
      )
      .get(sessionId);
    const modelLast = modelRow?.model ?? null;

    // Context window lookup: exact match in model_pricing → [1m] suffix → default.
    // Window must match the model that PRODUCED the measured usage (ctxRow.model),
    // not model_last — after a model change the gauge would use the wrong window.
    if (contextUsed != null) {
      const lookupModel: string | null = ctxRow.model ?? modelLast;
      let win = DEFAULT_WINDOW;
      if (lookupModel != null) {
        const pricingRow = this.db.raw
          .query<{ context_window: number }, [string]>(
            `SELECT context_window FROM model_pricing
             WHERE pattern = ? AND match_kind = 'exact' LIMIT 1`
          )
          .get(lookupModel) as any;
        if (pricingRow?.context_window != null) {
          win = pricingRow.context_window;
        } else if (lookupModel.endsWith("[1m]")) {
          win = MILLION_WINDOW;
        }
      }
      contextWindow = win;
      contextPct = contextWindow > 0 ? contextUsed / contextWindow : null;
    }

    // ---------------------------------------------------------------------------
    // Session identity from events: source of the first event; first NON-EMPTY
    // source_app/cwd. Empty string maps to NULL before binding so the UPSERT's
    // COALESCE(excluded.x, sessions.x) guard never clobbers a set value.
    // ---------------------------------------------------------------------------
    const ident = this.db.raw
      .query<{ source: string | null; source_app: string | null; cwd: string | null }, [string]>(
        `SELECT source,
                (SELECT source_app FROM events WHERE session_id = ?1 AND source_app != '' ORDER BY id LIMIT 1) AS source_app,
                (SELECT cwd FROM events WHERE session_id = ?1 AND cwd != '' ORDER BY id LIMIT 1) AS cwd
         FROM events WHERE session_id = ?1 ORDER BY id LIMIT 1`
      )
      .get(sessionId);
    const nonEmpty = (s: string | null | undefined): string | null => (s ? s : null);
    const source = nonEmpty(ident?.source);
    const sourceApp = nonEmpty(ident?.source_app);
    const cwd = nonEmpty(ident?.cwd);

    // ---------------------------------------------------------------------------
    // Attention sticky logic
    // ---------------------------------------------------------------------------
    const newStatus = result.status;
    const newAttnTs = result.attentionSinceTs;
    const newAttnInferred = result.inferred ? 1 : 0;

    let attentionSince: string | null;
    let attentionInferred: number;

    if (newStatus === "needs_you" && newAttnTs != null) {
      // Sticky: keep the earlier attention_since if already set in the existing row
      const prevAttnSince = existing?.attention_since ?? null;
      attentionSince =
        prevAttnSince != null && prevAttnSince <= newAttnTs
          ? prevAttnSince
          : newAttnTs;
      attentionInferred = newAttnInferred;
    } else {
      // Cleared when not needs_you
      attentionSince = null;
      attentionInferred = 0;
    }

    // ---------------------------------------------------------------------------
    // ended_at: MAX ts of session_end events when endedSeen
    // ---------------------------------------------------------------------------
    let endedAt: string | null = null;
    if (view.endedSeen) {
      const endRow = this.db.raw
        .query<{ ts: string }, [string]>(
          "SELECT MAX(ts) AS ts FROM events WHERE session_id = ? AND kind = 'session_end'"
        )
        .get(sessionId);
      if (endRow?.ts) endedAt = endRow.ts;
    }

    // ---------------------------------------------------------------------------
    // Version-bump comparison: did anything materially change?
    // ---------------------------------------------------------------------------
    const newKey: VersionKey = {
      status: newStatus,
      attention_since: attentionSince,
      attention_inferred: attentionInferred,
      tok_in: totals.ti,
      tok_out: totals.to_,
      tok_cache_r: totals.tcr,
      tok_cache_w: totals.tcw,
      cost_usd: totals.cost,
      context_pct: contextPct,
      model_last: modelLast,
      last_event_at: totals.last_ts ?? null,
      // Effective (post-COALESCE) identity: what the row will hold after the write
      source_app: sourceApp ?? existing?.source_app ?? null,
      cwd: cwd ?? existing?.cwd ?? null,
    };

    if (existing != null) {
      const oldKey: VersionKey = {
        status: existing.status ?? null,
        attention_since: existing.attention_since ?? null,
        attention_inferred: existing.attention_inferred ?? 0,
        tok_in: existing.tok_in ?? 0,
        tok_out: existing.tok_out ?? 0,
        tok_cache_r: existing.tok_cache_r ?? 0,
        tok_cache_w: existing.tok_cache_w ?? 0,
        cost_usd: existing.cost_usd ?? 0,
        context_pct: existing.context_pct ?? null,
        model_last: existing.model_last ?? null,
        last_event_at: existing.last_event_at ?? null,
        source_app: existing.source_app ?? null,
        cwd: existing.cwd ?? null,
      };
      if (keysEqual(oldKey, newKey)) return null; // no change → no write, no bump
    }

    // ---------------------------------------------------------------------------
    // Write the session row (UPSERT) inside a transaction
    // ---------------------------------------------------------------------------
    const nextVersion = existing != null ? (existing.session_version ?? 0) + 1 : 1;
    const statusChangedAt =
      existing == null || existing.status !== newStatus ? nowIso : (existing.status_changed_at ?? nowIso);

    this.db.raw.transaction(() => {
      this.db.raw.run(
        `INSERT INTO sessions (
           session_id, status, status_changed_at,
           attention_since, attention_inferred,
           session_version,
           model_last,
           context_used, context_window, context_pct,
           tok_in, tok_out, tok_cache_r, tok_cache_w,
           cost_usd, tool_count, error_count, compaction_count,
           last_event_at, started_at, ended_at,
           source, source_app, cwd
         ) VALUES (
           ?, ?, ?,
           ?, ?,
           ?,
           ?,
           ?, ?, ?,
           ?, ?, ?, ?,
           ?, ?, ?, ?,
           ?, ?, ?,
           ?, ?, ?
         )
         ON CONFLICT(session_id) DO UPDATE SET
           status             = excluded.status,
           status_changed_at  = excluded.status_changed_at,
           attention_since    = excluded.attention_since,
           attention_inferred = excluded.attention_inferred,
           session_version    = excluded.session_version,
           model_last         = excluded.model_last,
           context_used       = excluded.context_used,
           context_window     = excluded.context_window,
           context_pct        = excluded.context_pct,
           tok_in             = excluded.tok_in,
           tok_out            = excluded.tok_out,
           tok_cache_r        = excluded.tok_cache_r,
           tok_cache_w        = excluded.tok_cache_w,
           cost_usd           = excluded.cost_usd,
           tool_count         = excluded.tool_count,
           error_count        = excluded.error_count,
           compaction_count   = excluded.compaction_count,
           last_event_at      = excluded.last_event_at,
           started_at         = COALESCE(sessions.started_at, excluded.started_at),
           ended_at           = COALESCE(excluded.ended_at, sessions.ended_at),
           source             = COALESCE(excluded.source, sessions.source),
           source_app         = COALESCE(excluded.source_app, sessions.source_app),
           cwd                = COALESCE(excluded.cwd, sessions.cwd)`,
        [
          sessionId,
          newStatus,
          statusChangedAt,
          attentionSince,
          attentionInferred,
          nextVersion,
          modelLast,
          contextUsed,
          contextWindow,
          contextPct,
          totals.ti,
          totals.to_,
          totals.tcr,
          totals.tcw,
          totals.cost,
          totals.tools ?? 0,
          totals.errs ?? 0,
          totals.comps ?? 0,
          totals.last_ts ?? null,
          totals.first_ts ?? null,
          endedAt,
          source,
          sourceApp,
          cwd,
        ]
      );
    })();

    return { session_id: sessionId, status: newStatus, session_version: nextVersion };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function keysEqual(a: VersionKey, b: VersionKey): boolean {
  return (
    a.status === b.status &&
    a.attention_since === b.attention_since &&
    a.attention_inferred === b.attention_inferred &&
    a.tok_in === b.tok_in &&
    a.tok_out === b.tok_out &&
    a.tok_cache_r === b.tok_cache_r &&
    a.tok_cache_w === b.tok_cache_w &&
    // Compare cost with tolerance for floating-point (simple exact compare is fine here — values are sums of stored REALs)
    a.cost_usd === b.cost_usd &&
    a.context_pct === b.context_pct &&
    a.model_last === b.model_last &&
    a.last_event_at === b.last_event_at &&
    a.source_app === b.source_app &&
    a.cwd === b.cwd
  );
}
