import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { watch as chokidarWatch, type FSWatcher } from "chokidar"; // chokidar ^4: named exports only, NO globs — we watch explicit paths
import type { ArgusDb } from "../db";
import type { makePipeline } from "../pipeline";
import { Liveness } from "../liveness";
import { recordGap } from "../gaps";
import { getTailState, putTailState, setWatched, recordTailRow, invalidateFileRows } from "./state";
import { readIncremental } from "./reader";
import { parseCcLine, usedOffsetId } from "../parsers/cc";
import { parsePiLine } from "../parsers/pi";
import { parseRegistry } from "../parsers/cc-registry";
import { parseTaskFile } from "../parsers/cc-tasks";
import { parseAgentMeta } from "../parsers/cc-meta";
import { newCounters, type FileIdentity } from "../parsers/identity";

export interface TailerCfg {
  claudeDir: string | null; piDir: string | null;
  tailWindowDays: number; maxWatched: number; maxLineBytes: number;
  sweepMs?: number;   // discovery cadence (default 5_000; tests use 100)
  pollMs?: number;    // chokidar interval (default 400; tests use 80)
}
export interface TailerDeps {
  db: ArgusDb; pipeline: ReturnType<typeof makePipeline>;
  liveness: Liveness; stampCost: (env: Record<string, unknown>) => void;
  writerDepth: () => number; writerDegraded: () => boolean; now: () => number; cfg: TailerCfg;
}
export interface TailerStats { watched: number; lagMs: number | null; paused: boolean; overflow: number }

type FileClass = "cc-main" | "cc-subagent" | "cc-registry" | "cc-task" | "cc-meta" | "pi-session";

const HIGH_WATER = 10_000, LOW_WATER = 5_000; // §5.2 tailer tier
const DRAIN_YIELD_EVERY = 50;                 // B15: yield to the event loop every N files so HTTP stays responsive during cold-start backfill

export class Tailer {
  private watch: FSWatcher | null = null;
  private admitted = new Set<string>();
  private dirty = new Set<string>();
  private draining = false;
  private paused = false;
  private pausedSince: string | null = null;
  private overflow = 0;
  private lastDrainDoneAt: number | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private d: TailerDeps) {}

  async start(): Promise<void> {
    this.watch = chokidarWatch([], { usePolling: true, interval: this.d.cfg.pollMs ?? 400, binaryInterval: 1200, alwaysStat: true, ignoreInitial: false, awaitWriteFinish: false });
    this.watch.on("add", (p) => this.dirty.add(p));
    this.watch.on("change", (p) => this.dirty.add(p));
    this.sweep();                                    // initial discovery marks everything dirty via 'add'
    this.sweepTimer = setInterval(() => { this.sweep(); void this.drain(); }, this.d.cfg.sweepMs ?? 5_000);
    (this.sweepTimer as { unref?: () => void }).unref?.();
  }

  async stop(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    await this.watch?.close();
  }

  stats(): TailerStats {
    const lag = this.lastDrainDoneAt === null ? null : Math.max(0, this.d.now() - this.lastDrainDoneAt - (this.d.cfg.sweepMs ?? 5_000));
    return { watched: this.admitted.size, lagMs: lag, paused: this.paused, overflow: this.overflow };
  }

  /** Test hook + sweep body: one discovery + one full dirty-drain. */
  async drainOnce(): Promise<void> { this.sweep(); await this.drain(); }

  // ── discovery (B11): stat-only walk, bounded depth per root ──
  private sweep(): void {
    const cands: { path: string; mtimeMs: number; size: number; cls: FileClass }[] = [];
    const windowMs = this.d.cfg.tailWindowDays * 86_400_000;
    const cutoff = this.d.now() - windowMs;
    const push = (path: string, cls: FileClass) => {
      try { const st = statSync(path); if (st.isFile() && st.mtimeMs >= cutoff) cands.push({ path, mtimeMs: st.mtimeMs, size: st.size, cls }); } catch {}
    };
    const c = this.d.cfg.claudeDir;
    if (c !== null) {
      walk(join(c, "projects"), 4, (p) => {
        if (p.endsWith(".meta.json") && basename(dirname(p)) === "subagents") push(p, "cc-meta");
        else if (p.endsWith(".jsonl")) push(p, basename(dirname(p)) === "subagents" ? "cc-subagent" : "cc-main");
      });
      walk(join(c, "sessions"), 1, (p) => { if (p.endsWith(".json")) push(p, "cc-registry"); });
      walk(join(c, "tasks"), 2, (p) => { if (p.endsWith(".json")) push(p, "cc-task"); });
    }
    if (this.d.cfg.piDir !== null) {
      walk(join(this.d.cfg.piDir, "sessions"), 2, (p) => { if (p.endsWith(".jsonl")) push(p, "pi-session"); });
    }
    cands.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const admit = cands.slice(0, this.d.cfg.maxWatched);
    const next = new Set(admit.map((x) => x.path));
    this.overflow = Math.max(0, cands.length - next.size);
    this.classOf = new Map(cands.map((x) => [x.path, x.cls]));
    for (const p of this.admitted) if (!next.has(p)) { this.watch?.unwatch(p); setWatched(this.d.db, p, 0); }
    // DEVIATION (necessary): the skeleton only dirties NEWLY-admitted paths, leaving appends to
    // already-admitted files to chokidar's async 'change' event — which never fires within a
    // synchronous drainOnce() (tests don't sleep). Stat-only change detection here makes the
    // sweep self-sufficient: a file is dirty if it's new to the watch-set OR its on-disk
    // size/mtime diverged from persisted tail_state (size is the robust signal — append always
    // grows; mtime catches in-place rewrites that keep the same length).
    for (const x of admit) {
      if (!this.admitted.has(x.path)) { this.watch?.add(x.path); this.dirty.add(x.path); continue; }
      const st = getTailState(this.d.db, x.path);
      if (st === null || x.size !== st.size || x.mtimeMs !== st.mtime) this.dirty.add(x.path);
    }
    this.admitted = next;
  }
  private classOf = new Map<string, FileClass>();

  // ── drain: serialize file work; honor backpressure pause (§5.2) ──
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      if (this.paused && this.d.writerDepth() >= LOW_WATER) return;          // still flooded
      if (this.paused) {                                                      // resume: durable gap (§6.4)
        recordGap(this.d.db, { source: "all", session_id: null, from_ts: this.pausedSince!, to_ts: new Date(this.d.now()).toISOString(), reason: "tailer_paused", kinds_possibly_lost: [] });
        this.paused = false; this.pausedSince = null;
      }
      let sinceYield = 0;
      for (const path of [...this.dirty]) {
        if (this.d.writerDegraded() || this.d.writerDepth() > HIGH_WATER) {   // §5.2 flood OR §10.4 degraded read-only
          if (!this.paused) { this.paused = true; this.pausedSince = new Date(this.d.now()).toISOString(); }
          return;
        }
        this.dirty.delete(path);
        try { this.processFile(path); } catch { this.d.db.bumpCounter("tailer_file_errors"); }
        // B15: cooperatively yield so Bun's HTTP fetch loop runs between chunks
        // during a big cold-start backfill. setTimeout(0) is a macrotask — it lets
        // pending I/O/HTTP callbacks run, then resumes the drain. The `draining`
        // re-entrancy guard prevents an overlapping drain() during the await.
        if (++sinceYield >= DRAIN_YIELD_EVERY) {
          sinceYield = 0;
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }
      this.lastDrainDoneAt = this.d.now();
    } finally { this.draining = false; }
  }

  private processFile(path: string): void {
    const cls = this.classOf.get(path) ?? (path.endsWith(".jsonl") ? "cc-main" : "cc-registry");
    if (cls === "cc-registry") return this.processRegistry(path);
    if (cls === "cc-task") return this.processTask(path);
    if (cls === "cc-meta") return this.processMeta(path);
    return this.processJsonl(path, cls);
  }

  private processJsonl(path: string, cls: FileClass): void {
    const st = getTailState(this.d.db, path);
    let cur = { offset: st?.byte_offset ?? 0, headSha: st?.head_sha ?? null, size: st?.size ?? 0 };
    let r = readIncremental(path, cur, this.d.cfg.maxLineBytes);
    if (r.reread) {                                                          // §3.3 invalidation
      invalidateFileRows(this.d.db, path);
      cur = { offset: 0, headSha: null, size: 0 };
      r = readIncremental(path, cur, this.d.cfg.maxLineBytes);
    }
    if (r.oversize > 0) this.d.db.bumpCounter("parser_oversize_lines", r.oversize);
    if (r.lines.length === 0 && r.newOffset === cur.offset) { this.saveState(path, r); return; }
    const ident = this.identityFor(path, cls);
    const c = newCounters();
    const fileMtimeIso = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const drafts: Record<string, unknown>[] = [];
    const offsetRows: string[] = [];
    for (const line of r.lines) {
      let obj: unknown;
      try { obj = JSON.parse(line.text); } catch { c.malformed++; continue; }
      const out = cls === "pi-session" ? parsePiLine(obj, ident, c) : parseCcLine(obj, ident, line.byteOffset, c);
      for (const d of out) {
        if (d.ts === new Date(0).toISOString()) d.ts = fileMtimeIso;        // uuid-less CC lines carry no timestamp
        if (cls !== "pi-session" && usedOffsetId(obj)) offsetRows.push(d.event_id as string);
        if (d.source === "cc") this.d.stampCost(d);                          // §7: tail CC usage rows cost-stamp like the cc route
        drafts.push(d);
      }
    }
    // PI identity: first line of a pi file is the header; ident.sessionId comes from it (cached)
    this.bumpCounters(c, ident.sessionId);
    let allAccepted = true;
    for (let i = 0; i < drafts.length; i += 500) {                           // B9: chunked ingest
      const res = this.d.pipeline.ingest(drafts.slice(i, i + 500));
      if (res.backpressure) { allAccepted = false; break; }
    }
    if (allAccepted) {
      for (const id of offsetRows) recordTailRow(this.d.db, path, id);
      this.saveState(path, r);
      // §4.2a transcript_path: UPSERT, not a conditional UPDATE — on the first drain the
      // sessions row may not exist yet (derive's onFlush / processRegistry can run after this
      // cc-main file in the dirty set), and a bare UPDATE would no-op then never retry (later
      // drains early-return on no-new-lines). Creating a minimal row here is safe: derive's
      // later writes COALESCE/overwrite the derived columns; we only pin transcript_path.
      if (cls === "cc-main") this.d.db.raw.run(
        `INSERT INTO sessions (session_id, source, transcript_path, status, session_version)
         VALUES (?, 'cc', ?, 'unknown', 0)
         ON CONFLICT(session_id) DO UPDATE SET transcript_path = COALESCE(sessions.transcript_path, excluded.transcript_path)`,
        [ident.sessionId, path]);
    }
    // not accepted → offsets NOT advanced; the file stays dirty for the next drain
    if (!allAccepted) this.dirty.add(path);
  }

  private identityFor(path: string, cls: FileClass): FileIdentity {
    if (cls === "cc-subagent") {
      const agentId = basename(path).replace(/\.jsonl$/, "");
      const sessionDir = dirname(dirname(path));                              // …/<sessionId>/subagents/x.jsonl
      return { sessionId: basename(sessionDir), filePath: path, agentId, parentAgentId: null, isSubagent: true };
    }
    if (cls === "pi-session") {
      const cached = this.piSid.get(path);
      if (cached) return { sessionId: cached, filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      try {
        const first = readFileSync(path, "utf8").slice(0, 4096).split("\n")[0]!;
        const h = JSON.parse(first);
        const sid = typeof h.id === "string" && h.id !== "" ? h.id : basename(path).replace(/\.jsonl$/, "");
        this.piSid.set(path, sid);
        return { sessionId: sid, filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      } catch {
        return { sessionId: basename(path).replace(/\.jsonl$/, ""), filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
      }
    }
    return { sessionId: basename(path).replace(/\.jsonl$/, ""), filePath: path, agentId: null, parentAgentId: null, isSubagent: false };
  }
  private piSid = new Map<string, string>();

  private processRegistry(path: string): void {
    const text = readSafe(path); if (text === null) return;
    const rec = parseRegistry(text); if (rec === null) return;
    this.d.liveness.feed(rec.sessionId, rec.updatedAtMs);                    // B9
    // §4.2a starting/headless: ensure a sessions row exists; COALESCE keeps derive's writes
    this.d.db.raw.run(
      `INSERT INTO sessions (session_id, source, source_app, cwd, pid, status, session_version)
       VALUES (?, 'cc', ?, ?, ?, 'unknown', 0)
       ON CONFLICT(session_id) DO UPDATE SET
         pid = excluded.pid,
         cwd = COALESCE(sessions.cwd, excluded.cwd),
         source_app = COALESCE(sessions.source_app, excluded.source_app)`,
      [rec.sessionId, leafOf(rec.cwd), rec.cwd, rec.pid]);
  }

  private processTask(path: string): void {
    if (basename(path).startsWith(".")) return;                              // .lock
    const text = readSafe(path); if (text === null) return;
    const sid = basename(dirname(path));
    const mtime = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const d = parseTaskFile(text, sid, mtime);
    if (d !== null) this.d.pipeline.ingest([d]);
  }

  private processMeta(path: string): void {
    const text = readSafe(path); if (text === null) return;
    const agentId = basename(path).replace(/\.meta\.json$/, "");
    const sid = basename(dirname(dirname(path)));
    const mtime = new Date(statSafe(path)?.mtimeMs ?? this.d.now()).toISOString();
    const d = parseAgentMeta(text, sid, agentId, mtime);
    if (d !== null) this.d.pipeline.ingest([d]);
  }

  private saveState(path: string, r: { newOffset: number; newSize: number; headSha: string | null }): void {
    putTailState(this.d.db, path, { byte_offset: r.newOffset, size: r.newSize, mtime: statSafe(path)?.mtimeMs ?? 0, head_sha: r.headSha, watched: 1 });
  }

  private bumpCounters(c: { malformed: number; unmapped: number; identityMismatch: number }, sid: string): void {
    if (c.malformed > 0) this.d.db.bumpCounter("parser_malformed_lines", c.malformed);
    if (c.unmapped > 0) this.d.db.bumpCounter("parser_unmapped_lines", c.unmapped);
    if (c.identityMismatch > 0) this.d.db.bumpCounter("parser_identity_mismatch", c.identityMismatch);
    if (c.malformed > 0 || c.identityMismatch > 0) {
      this.d.db.raw.run(
        `UPDATE sessions SET parser_malformed_lines = COALESCE(parser_malformed_lines,0)+?,
                             parser_identity_mismatch = COALESCE(parser_identity_mismatch,0)+? WHERE session_id=?`,
        [c.malformed, c.identityMismatch, sid]);
    }
  }
}

function walk(root: string, depth: number, fn: (p: string) => void): void {
  if (depth < 0) return;
  let entries: import("node:fs").Dirent[];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = join(root, e.name);
    if (e.isDirectory()) walk(p, depth - 1, fn);
    else fn(p);
  }
}
function readSafe(p: string): string | null { try { return readFileSync(p, "utf8"); } catch { return null; } }
function statSafe(p: string): import("node:fs").Stats | null { try { return statSync(p); } catch { return null; } }
function leafOf(cwd: string): string { const parts = cwd.split(/[/\\]+/).filter(Boolean); return parts[parts.length - 1] ?? ""; }
