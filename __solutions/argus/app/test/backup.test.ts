import { describe, test, expect, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, type ArgusDb } from "../src/db";
import { runBackup, type BackupResult } from "../src/backup";

const tmps: string[] = [];
function tmp(): string { const d = mkdtempSync(join(tmpdir(), "argus-bk-")); tmps.push(d); return d; }
afterEach(() => { for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true }); });

function seededDb(): ArgusDb {
  const db = openDb(":memory:");
  db.raw.query("INSERT INTO meta (key, value) VALUES ('x','1')").run();
  return db;
}

describe("daily backup (§12.7)", () => {
  test("runBackup writes argus-<date>.db into the backup dir", () => {
    const db = seededDb();
    const dir = tmp();
    const r: BackupResult = runBackup(db, dir, 7, "2026-06-11");
    expect(r.ok).toBe(true);
    expect(existsSync(join(dir, "argus-2026-06-11.db"))).toBe(true);
    db.raw.close();
  });

  test("keep-7 rotation prunes the oldest BEFORE writing (rotate-before-write)", () => {
    const db = seededDb();
    const dir = tmp();
    for (const d of ["2026-06-01","2026-06-02","2026-06-03","2026-06-04","2026-06-05","2026-06-06","2026-06-07"]) {
      writeFileSync(join(dir, `argus-${d}.db`), "old");
    }
    const r = runBackup(db, dir, 7, "2026-06-11");
    expect(r.ok).toBe(true);
    const files = readdirSync(dir).filter((f) => f.startsWith("argus-") && f.endsWith(".db")).sort();
    expect(files.length).toBe(7);
    expect(files).toContain("argus-2026-06-11.db");
    expect(files).not.toContain("argus-2026-06-01.db");
    // rotate-BEFORE-write: the oldest pruned victim is surfaced in the result.
    expect(r.pruned).toContain("argus-2026-06-01.db");
    db.raw.close();
  });

  test("keep=1 keeps exactly one (the floor config now guarantees as minimum)", () => {
    const db = seededDb();
    const dir = tmp();
    for (const d of ["2026-06-08","2026-06-09","2026-06-10"]) {
      writeFileSync(join(dir, `argus-${d}.db`), "old");
    }
    // config clamps ARGUS_BACKUP_KEEP to a floor of 1; runBackup with keep=1 must
    // prune to keep-1 (=0) BEFORE writing, leaving exactly the new backup.
    const r = runBackup(db, dir, 1, "2026-06-11");
    expect(r.ok).toBe(true);
    const files = readdirSync(dir).filter((f) => f.startsWith("argus-") && f.endsWith(".db")).sort();
    expect(files.length).toBe(1);
    expect(files).toEqual(["argus-2026-06-11.db"]);
    expect(r.pruned.sort()).toEqual(["argus-2026-06-08.db","argus-2026-06-09.db","argus-2026-06-10.db"]);
    db.raw.close();
  });

  test("backup failure (unwritable dir) returns ok:false, never throws, never partial", () => {
    const db = seededDb();
    // §10.4: a backup that can't be written is skipped + surfaced, never partial.
    // Use a dir path UNDER a regular file: mkdirSync cannot create it (ENOTDIR)
    // on both Windows and POSIX. A bare POSIX path like /nonexistent/... is NOT
    // reliably unwritable on Windows — mkdirSync resolves the leading "/" to the
    // cwd drive and SUCCEEDS, which would let the VACUUM succeed and leave stray
    // files. A path under a file fails deterministically everywhere.
    const base = tmp();
    const filePath = join(base, "not-a-dir");
    writeFileSync(filePath, "x");
    const unwritableDir = join(filePath, "backup"); // child of a regular file
    const r = runBackup(db, unwritableDir, 7, "2026-06-11");
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
    // Never partial: no stray dated backup created.
    expect(existsSync(join(unwritableDir, "argus-2026-06-11.db"))).toBe(false);
    db.raw.close();
  });
});
