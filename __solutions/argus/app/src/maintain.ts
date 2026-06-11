import type { ArgusDb } from "./db";

const AGENT_START = new Set(["agent_start", "subagent_start"]);
const AGENT_END = new Set(["agent_end", "subagent_stop"]);

/** B11: derive agents/tasks/session-identity columns from committed rows. Runs inside
 *  onFlush AFTER commit; one transaction here. Chunked IN-lists (≤500). Idempotent —
 *  replays converge because every write is an upsert keyed on natural identity. */
export function maintainFromRows(db: ArgusDb, rowids: number[]): void {
  if (rowids.length === 0) return;
  for (let i = 0; i < rowids.length; i += 500) {
    const chunk = rowids.slice(i, i + 500);
    const rows = db.raw.query<any, any[]>(
      `SELECT id, kind, name, session_id, agent_id, parent_agent_id, ts, payload
       FROM events WHERE id IN (${chunk.map(() => "?").join(",")}) ORDER BY id`
    ).all(...chunk);
    db.raw.transaction(() => { for (const r of rows) apply(db, r); })();
  }
}

function apply(db: ArgusDb, r: any): void {
  const p = safeParse(r.payload);
  if (AGENT_START.has(r.kind) && r.agent_id) {
    db.raw.run(
      `INSERT INTO agents (agent_id, session_id, type, name, parent_agent_id, status, started_at)
       VALUES (?, ?, ?, ?, ?, 'running', ?)
       ON CONFLICT(agent_id, session_id) DO UPDATE SET
         type = COALESCE(NULLIF(excluded.type, ''), agents.type),
         name = COALESCE(NULLIF(excluded.name, ''), agents.name),
         parent_agent_id = COALESCE(excluded.parent_agent_id, agents.parent_agent_id),
         started_at = COALESCE(agents.started_at, excluded.started_at)`,
      [r.agent_id, r.session_id, str(p?.agent_type), r.name ?? "", r.parent_agent_id, r.ts]);
  } else if (AGENT_END.has(r.kind) && r.agent_id) {
    // SELF-HEALING ORDER DEPENDENCY: if a stop row is processed before its agent_start
    // exists (lower rowid after a partial/out-of-order tail reread), this UPDATE no-ops and
    // the agent transiently stays 'running'. The B9 whole-file reread re-presents the stop
    // in a later maintain pass → converges to 'done'. Do NOT "optimize" the reread away.
    db.raw.run(`UPDATE agents SET status='done', ended_at=?, current_tool=NULL WHERE agent_id=? AND session_id=?`, [r.ts, r.agent_id, r.session_id]);
  } else if (r.kind === "tool_start" && r.agent_id) {
    db.raw.run(`UPDATE agents SET current_tool=? WHERE agent_id=? AND session_id=? AND status IS NOT 'done'`, [r.name ?? "", r.agent_id, r.session_id]);
  } else if (r.kind === "tool_end" && r.agent_id) {
    db.raw.run(`UPDATE agents SET current_tool=NULL WHERE agent_id=? AND session_id=?`, [r.agent_id, r.session_id]);
  } else if (r.kind === "task_update") {
    const taskId = str(p?.task_id) || str(p?.id);
    if (taskId !== "") {
      db.raw.run(
        `INSERT INTO tasks (session_id, task_id, subject, status, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id, task_id) DO UPDATE SET
           subject = COALESCE(NULLIF(excluded.subject, ''), tasks.subject),
           status = excluded.status, updated_at = excluded.updated_at`,
        [r.session_id, taskId, str(p?.subject) || (r.name ?? ""), str(p?.status), r.ts]);
    }
  } else if (r.kind === "custom" && r.name === "ai-title") {
    const t = str(p?.aiTitle);
    if (t !== "") db.raw.run(`UPDATE sessions SET title=? WHERE session_id=? AND title IS NOT ?`, [t, r.session_id, t]);
  }
  // §4.2a: any cc row whose payload carries gitBranch refreshes the session's branch.
  const branch = str(p?.gitBranch);
  if (branch !== "") db.raw.run(`UPDATE sessions SET git_branch=? WHERE session_id=? AND git_branch IS NOT ?`, [branch, r.session_id, branch]);
  // Agent money: recompute from elected rows for the touched agent (local scale, §6.3 style).
  if (r.agent_id) {
    db.raw.run(
      `UPDATE agents SET
         tok_total = (SELECT COALESCE(SUM(tok_in + tok_out + tok_cache_r + tok_cache_w), 0) FROM events WHERE agent_id=? AND session_id=? AND elected=1),
         cost_usd  = (SELECT COALESCE(SUM(cost_usd), 0) FROM events WHERE agent_id=? AND session_id=? AND elected=1)
       WHERE agent_id=? AND session_id=?`,
      [r.agent_id, r.session_id, r.agent_id, r.session_id, r.agent_id, r.session_id]);
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
function safeParse(s: string): any { try { return JSON.parse(s); } catch { return null; } }
