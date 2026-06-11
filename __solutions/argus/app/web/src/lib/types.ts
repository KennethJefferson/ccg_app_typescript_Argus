export type Status = "working" | "needs_you" | "idle" | "done" | "error" | "unknown";

export interface SessionRow {
  session_id: string; source: string; source_app: string | null;
  cwd: string | null; transcript_path: string | null; pid: number | null;
  started_at: string | null; last_event_at: string | null; ended_at: string | null;
  status: Status | null; status_changed_at: string | null;
  attention_since: string | null; attention_inferred: 0 | 1 | null;
  session_version: number; model_last: string | null;
  context_used: number | null; context_window: number | null; context_pct: number | null;
  title: string | null; git_branch: string | null;
  tok_in: number | null; tok_out: number | null; tok_cache_r: number | null; tok_cache_w: number | null;
  cost_usd: number | null; tool_count: number | null; error_count: number | null;
  compaction_count: number | null;
}

export interface GapRow {
  id: number; source: string | null; session_id: string | null;
  from_ts: string | null; to_ts: string | null; reason: string | null;
  kinds_possibly_lost: string[];
}

export interface AgentRow {
  agent_id: string; session_id: string; type: string | null; name: string | null;
  parent_agent_id: string | null; status: string | null; current_tool: string | null;
  started_at: string | null; ended_at: string | null; tok_total: number | null; cost_usd: number | null;
}

export interface TaskRow {
  session_id: string; task_id: string; subject: string | null;
  status: string | null; updated_at: string | null;
}

export interface EventRow {
  id: number; event_id: string; source: string | null; source_app: string | null;
  session_id: string; agent_id: string | null; seq: number | null;
  ts: string | null; kind: string | null; name: string | null; model: string | null;
  tok_in: number | null; tok_out: number | null; tok_cache_r: number | null; tok_cache_w: number | null;
  cost_usd: number | null; cost_source: "computed" | "reported" | "unpriced" | null;
  ingest_path: string | null; payload: unknown;
  // Present on the REST /api/sessions/:id/events response; absent on SSE argus.event frames.
  elected?: 0 | 1 | null;
  received_at?: string | null;
}

export interface Snapshot {
  sessions: SessionRow[];
  counts: Record<string, number>;
  today: { cost_usd: number; tok_total: number; events: number };
  max_rowid: number;
  gaps: GapRow[];
}

export interface UsageResponse {
  total: { cost_usd: number; tok_in: number; tok_out: number; tok_cache_r: number; tok_cache_w: number; events: number };
  groups: { key: string; cost_usd: number; tok_total: number; events: number }[];
  incomplete: { unpriced_models: number; unkeyed_usage_rows: number; gaps_in_range: number };
}

// 5h-block analytics — field names verified against server src/blocks.ts:
// spend (NOT cost_usd), event_count (NOT events), burn_per_h (NOT burn_per_hour).
export interface Block { start: string; end: string; spend: number; event_count: number; }
export interface CurrentBlock extends Block { burn_per_h: number; projected: number; resets_at: string; }
export interface BlocksResponse { current: CurrentBlock | null; today: Block[]; }

export interface StatusResponse {
  counters: Record<string, number>;
  unpriced_models: string[];
  gaps: GapRow[];
  db: { size_bytes: number; wal_bytes: number | null };
  events_per_day: { day: string; n: number }[];
  tailer: { watched: number; lagMs: number | null; paused: boolean; overflow: number };
  writer: { depth: number; bytes: number; lastFlushError: string | null };
  schema_rev?: string | null;
  disk?: {
    db_bytes: number;
    wal_bytes: number | null;
    backup_bytes: number;
    soft_limit_bytes: number | null;
    projected_days: number | null;
  };
  backup?: {
    last_backup_at: string | null;
    last_backup_ok: boolean | null;
    last_backup_error: string | null;
  };
}

export interface FiltersResponse { apps: string[]; sessions: string[]; kinds: string[]; }
