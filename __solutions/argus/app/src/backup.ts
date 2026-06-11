import { mkdirSync, readdirSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ArgusDb } from "./db";

export interface BackupResult { ok: boolean; path?: string; pruned: string[]; error?: string }

/** §12.7 daily backup: prune oldest-first to keep ≤ (keep-1) so the new file has
 *  room, then `VACUUM INTO` a dated file. Failure is RETURNED (skipped + surfaced),
 *  never thrown, never partial — on a VACUUM error we unlink any stray partial.
 *  `dateStr` (YYYY-MM-DD) is injected so the caller owns "now" and tests are
 *  deterministic. */
export function runBackup(db: ArgusDb, dir: string, keep: number, dateStr: string): BackupResult {
  const pruned: string[] = [];
  try {
    mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { ok: false, pruned, error: `mkdir failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  // Rotate BEFORE write: keep the (keep-1) newest existing backups so that after
  // writing the new one we hold exactly `keep`. Lexical sort == chronological for
  // YYYY-MM-DD names.
  const existing = readdirSync(dir)
    .filter((f) => /^argus-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort();
  while (existing.length > keep - 1) {
    const victim = existing.shift()!;
    try { unlinkSync(join(dir, victim)); pruned.push(victim); } catch { /* best-effort prune */ }
  }
  const target = join(dir, `argus-${dateStr}.db`);
  // VACUUM INTO requires the target NOT exist — remove a same-date re-run.
  try { if (existsSync(target)) unlinkSync(target); } catch { /* fall through */ }
  try {
    // The path is server-controlled (not user input); quote-escape single quotes.
    db.raw.query(`VACUUM INTO '${target.replace(/'/g, "''")}'`).run();
    return { ok: true, path: target, pruned };
  } catch (err) {
    try { if (existsSync(target)) unlinkSync(target); } catch { /* ignore */ }
    return { ok: false, pruned, error: err instanceof Error ? err.message : String(err) };
  }
}
