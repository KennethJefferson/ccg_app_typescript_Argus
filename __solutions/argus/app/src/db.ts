import { Database } from "bun:sqlite";

// Full allowlist of column names in the events table — used to validate insertEventRaw keys.
const EVENTS_COLUMNS = new Set([
  "id", "event_id", "schema_version", "source", "source_app",
  "session_id", "agent_id", "parent_agent_id", "seq",
  "ts", "received_at", "kind", "name", "model", "provider", "cwd",
  "tok_in", "tok_out", "tok_cache_r", "tok_cache_w",
  "cost_usd", "cost_source", "ingest_path",
  "elected", "payload", "data_version",
]);

const DDL_TABLES = `
CREATE TABLE IF NOT EXISTS events (
  id              INTEGER PRIMARY KEY,
  event_id        TEXT UNIQUE NOT NULL,
  schema_version  INT,
  source          TEXT,
  source_app      TEXT,
  session_id      TEXT,
  agent_id        TEXT,
  parent_agent_id TEXT,
  seq             INT,
  ts              TEXT,
  received_at     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  kind            TEXT,
  name            TEXT,
  model           TEXT,
  provider        TEXT,
  cwd             TEXT,
  tok_in          INT,
  tok_out         INT,
  tok_cache_r     INT,
  tok_cache_w     INT,
  cost_usd        REAL,
  cost_source     TEXT,
  ingest_path     TEXT,
  elected         INT NOT NULL DEFAULT 0,
  payload         TEXT NOT NULL,
  data_version    INT
);

CREATE TABLE IF NOT EXISTS msg_index (
  nat_key          TEXT PRIMARY KEY,
  source           TEXT,
  session_id       TEXT,
  push_event_id    TEXT,
  tail_event_id    TEXT,
  elected_event_id TEXT,
  usage_present    INT,
  file_path        TEXT,
  file_line_uuid   TEXT,
  file_byte_offset INT,
  updated_at       TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id               TEXT PRIMARY KEY,
  source                   TEXT,
  source_app               TEXT,
  cwd                      TEXT,
  transcript_path          TEXT,
  pid                      INT,
  started_at               TEXT,
  last_event_at            TEXT,
  ended_at                 TEXT,
  status                   TEXT,
  status_changed_at        TEXT,
  attention_since          TEXT,
  attention_inferred       INT,
  session_version          INT NOT NULL DEFAULT 0,
  model_last               TEXT,
  context_used             INT,
  context_window           INT,
  context_pct              REAL,
  title                    TEXT,
  git_branch               TEXT,
  tok_in                   INT,
  tok_out                  INT,
  tok_cache_r              INT,
  tok_cache_w              INT,
  cost_usd                 REAL,
  tool_count               INT,
  error_count              INT,
  compaction_count         INT,
  data_version             INT,
  parser_malformed_lines   INT,
  parser_identity_mismatch INT
);

CREATE TABLE IF NOT EXISTS agents (
  agent_id        TEXT,
  session_id      TEXT,
  type            TEXT,
  name            TEXT,
  parent_agent_id TEXT,
  status          TEXT,
  current_tool    TEXT,
  started_at      TEXT,
  ended_at        TEXT,
  tok_total       INT,
  cost_usd        REAL,
  PRIMARY KEY (agent_id, session_id)
);

CREATE TABLE IF NOT EXISTS tasks (
  session_id TEXT,
  task_id    TEXT,
  subject    TEXT,
  status     TEXT,
  updated_at TEXT,
  PRIMARY KEY (session_id, task_id)
);

CREATE TABLE IF NOT EXISTS model_pricing (
  pattern           TEXT PRIMARY KEY,
  provider          TEXT,
  match_kind        TEXT,
  in_per_mtok       REAL,
  out_per_mtok      REAL,
  cache_r_per_mtok  REAL,
  cache_w_per_mtok  REAL,
  context_window    INT,
  updated_at        TEXT
);

CREATE TABLE IF NOT EXISTS tail_state (
  path        TEXT PRIMARY KEY,
  byte_offset INT,
  size        INT,
  mtime       INT,
  head_sha    TEXT,
  watched     INT
);

CREATE TABLE IF NOT EXISTS tail_rows (
  file_path TEXT,
  event_id  TEXT,
  PRIMARY KEY (file_path, event_id)
);

CREATE TABLE IF NOT EXISTS gaps (
  id                 INTEGER PRIMARY KEY,
  source             TEXT,
  session_id         TEXT,
  from_ts            TEXT,
  to_ts              TEXT,
  reason             TEXT,
  kinds_possibly_lost TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
`;

const DDL_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_events_session_id ON events (session_id, id);
CREATE INDEX IF NOT EXISTS idx_events_kind ON events (kind, id);
CREATE INDEX IF NOT EXISTS idx_events_source_app ON events (source_app, id);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_events_source_session_seq ON events (source, session_id, seq) WHERE seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_elected_model_ts ON events (elected, model, ts);
`;

export class ArgusDb {
  // Prepared statement cache: column-list-key → prepared statement
  private _insertCache = new Map<string, ReturnType<Database["prepare"]>>();

  constructor(public raw: Database) {}

  migrate(): void {
    // Set WAL mode (returns a row — must use query not run)
    this.raw.query("PRAGMA journal_mode=WAL").get();
    this.raw.run("PRAGMA synchronous=NORMAL;");

    // Create tables and indexes (idempotent: IF NOT EXISTS)
    this.raw.run(DDL_TABLES);
    this.raw.run(DDL_INDEXES);

    // Additive migration helper (used for future columns — zero calls today)
    // ensureColumn is defined below and available for future migration revisions.

    // Set schema_rev only if not yet set (additive / idempotent)
    if (this.getMeta("schema_rev") === null) {
      this.setMeta("schema_rev", "1");
    }
  }

  getMeta(k: string): string | null {
    const row = this.raw.query<{ value: string }, [string]>(
      "SELECT value FROM meta WHERE key = ?"
    ).get(k);
    return row?.value ?? null;
  }

  setMeta(k: string, v: string): void {
    this.raw.run(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [k, v]
    );
  }

  bumpCounter(k: string, by = 1): void {
    // A non-numeric existing value CASTs to 0 by design (meta is internal-only).
    this.raw.run(
      `INSERT INTO meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + ? AS TEXT)`,
      [k, String(by), by]
    );
  }

  insertEventRaw(row: Record<string, unknown>): number | null {
    const keys = Object.keys(row).sort();

    // Validate all keys are known events columns
    for (const k of keys) {
      if (!EVENTS_COLUMNS.has(k)) {
        throw new Error(`insertEventRaw: unknown column "${k}"`);
      }
    }

    const cacheKey = keys.join(",");
    let stmt = this._insertCache.get(cacheKey);
    if (!stmt) {
      const cols = keys.join(", ");
      const placeholders = keys.map(() => "?").join(", ");
      stmt = this.raw.prepare(
        `INSERT OR IGNORE INTO events (${cols}) VALUES (${placeholders})`
      );
      this._insertCache.set(cacheKey, stmt);
    }

    const values = keys.map((k) => row[k]) as import("bun:sqlite").SQLQueryBindings[];
    const result = stmt.run(...values);
    return result.changes > 0 ? Number(result.lastInsertRowid) : null;
  }

  // Additive migration helper: adds a column if it doesn't exist yet.
  // Zero columns are added today; this is scaffolding for future revisions.
  ensureColumn(table: string, colDef: string): void {
    const colName = colDef.trim().split(/\s+/)[0];
    const existing = this.raw.query<{ name: string }, []>(
      `PRAGMA table_info(${table})`
    ).all();
    const exists = existing.some((r) => r.name === colName);
    if (!exists) {
      this.raw.run(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
    }
  }
}

export function openDb(path: string): ArgusDb {
  const db = new ArgusDb(new Database(path));
  db.migrate();
  return db;
}
