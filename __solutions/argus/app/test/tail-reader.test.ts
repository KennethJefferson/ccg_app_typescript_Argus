import { test, expect } from "bun:test";
import { writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDb, tmpDir } from "./helpers";
import { getTailState, putTailState, recordTailRow, invalidateFileRows } from "../src/tail/state";
import { readIncremental } from "../src/tail/reader";

test("incremental read: only new complete lines; partial trailing line held back", () => {
  const t = tmpDir();
  const f = join(t.path, "a.jsonl");
  writeFileSync(f, '{"a":1}\n{"a":2}\n{"a":3');           // 3rd line incomplete
  const r1 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 8 * 1024 * 1024);
  expect(r1.reread).toBe(false);
  expect(r1.lines.map((l) => l.text)).toEqual(['{"a":1}', '{"a":2}']);
  appendFileSync(f, '}\n{"a":4}\n');
  const r2 = readIncremental(f, { offset: r1.newOffset, headSha: r1.headSha, size: r1.newSize }, 8 * 1024 * 1024);
  expect(r2.lines.map((l) => l.text)).toEqual(['{"a":3}', '{"a":4}']);
  expect(r2.lines[0]!.byteOffset).toBe(r1.newOffset);     // offsets are absolute file positions
  t.dispose();
});

test("oversize line skipped + counted, never buffered; reading continues after it", () => {
  const t = tmpDir();
  const f = join(t.path, "big.jsonl");
  writeFileSync(f, '{"ok":1}\n' + '{"big":"' + "x".repeat(64) + '"}\n' + '{"ok":2}\n');
  const r = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 32); // 32-byte cap
  expect(r.lines.map((l) => l.text)).toEqual(['{"ok":1}', '{"ok":2}']);
  expect(r.oversize).toBe(1);
  t.dispose();
});

test("rewrite detection: shrink or head change → reread flag", () => {
  const t = tmpDir();
  const f = join(t.path, "r.jsonl");
  writeFileSync(f, '{"v":1}\n{"v":2}\n');
  const r1 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 1024);
  writeFileSync(f, '{"DIFFERENT":true}\n');               // wholesale rewrite, smaller
  const r2 = readIncremental(f, { offset: r1.newOffset, headSha: r1.headSha, size: r1.newSize }, 1024);
  expect(r2.reread).toBe(true);
  const r3 = readIncremental(f, { offset: 0, headSha: null, size: 0 }, 1024); // caller resets after invalidating
  expect(r3.lines.length).toBe(1);
  t.dispose();
});

test("tail_state roundtrip + ghost invalidation deletes only tracked rows", () => {
  const db = tmpDb();
  putTailState(db, "C:/x/a.jsonl", { byte_offset: 10, size: 20, mtime: 5, head_sha: "ab", watched: 1 });
  expect(getTailState(db, "C:/x/a.jsonl")!.byte_offset).toBe(10);
  db.raw.run(`INSERT INTO events (event_id, payload, elected) VALUES ('ghost-1', '{}', 1), ('keep-1', '{}', 1)`);
  recordTailRow(db, "C:/x/a.jsonl", "ghost-1");
  const n = invalidateFileRows(db, "C:/x/a.jsonl");
  expect(n).toBe(1);
  expect(db.raw.query("SELECT COUNT(*) c FROM events WHERE event_id='ghost-1'").get()).toEqual({ c: 0 });
  expect(db.raw.query("SELECT COUNT(*) c FROM events WHERE event_id='keep-1'").get()).toEqual({ c: 1 });
  expect(db.raw.query("SELECT COUNT(*) c FROM tail_rows").get()).toEqual({ c: 0 });
});
