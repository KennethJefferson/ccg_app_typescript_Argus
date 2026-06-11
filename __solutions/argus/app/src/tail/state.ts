import type { ArgusDb } from "../db";

export interface TailStateRow { byte_offset: number; size: number; mtime: number; head_sha: string | null; watched: number }

export function getTailState(db: ArgusDb, path: string): TailStateRow | null {
  return db.raw.query<TailStateRow, [string]>(
    "SELECT byte_offset, size, mtime, head_sha, watched FROM tail_state WHERE path = ?").get(path) ?? null;
}

export function putTailState(db: ArgusDb, path: string, s: TailStateRow): void {
  db.raw.run(
    `INSERT INTO tail_state (path, byte_offset, size, mtime, head_sha, watched) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET byte_offset=excluded.byte_offset, size=excluded.size,
       mtime=excluded.mtime, head_sha=excluded.head_sha, watched=excluded.watched`,
    [path, s.byte_offset, s.size, s.mtime, s.head_sha, s.watched]);
}

export function setWatched(db: ArgusDb, path: string, watched: 0 | 1): void {
  db.raw.run("UPDATE tail_state SET watched=? WHERE path=?", [watched, path]);
}

/** Ghost bookkeeping (§3.3): offset-derived ids only. */
export function recordTailRow(db: ArgusDb, path: string, eventId: string): void {
  db.raw.run("INSERT OR IGNORE INTO tail_rows (file_path, event_id) VALUES (?, ?)", [path, eventId]);
}

/** Whole-file reread: delete the file's offset-derived rows (they were elect-self,
 *  unkeyed, money-irrelevant — §5.3) and clear bookkeeping. Returns rows deleted. */
export function invalidateFileRows(db: ArgusDb, path: string): number {
  let n = 0;
  db.raw.transaction(() => {
    n = db.raw.run("DELETE FROM events WHERE event_id IN (SELECT event_id FROM tail_rows WHERE file_path=?)", [path]).changes;
    db.raw.run("DELETE FROM tail_rows WHERE file_path=?", [path]);
  })();
  return n;
}
