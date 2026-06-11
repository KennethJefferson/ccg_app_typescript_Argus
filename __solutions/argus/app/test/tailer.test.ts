import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDb, tmpDir } from "./helpers";
import { Tailer } from "../src/tail/tailer";
import { Liveness } from "../src/liveness";
import { Writer } from "../src/writer";
import { makePipeline } from "../src/pipeline";

const FIX = join(import.meta.dir, "..", "evidence", "identity-fixtures");

function fakeHome(t: { path: string }) {
  const claude = join(t.path, "claude");
  const pi = join(t.path, "pi");
  const proj = join(claude, "projects", "E--Fake-Proj");
  mkdirSync(join(proj, "fa0f-sess", "subagents"), { recursive: true });
  mkdirSync(join(claude, "sessions"), { recursive: true });
  mkdirSync(join(claude, "tasks", "fa0f-sess"), { recursive: true });
  mkdirSync(join(pi, "sessions", "--E--fake--"), { recursive: true });
  // session id inside the fixture must match the filename stem → rename accordingly
  const ccLines = readFileSync(join(FIX, "cc-transcript.jsonl"), "utf8");
  const sid = JSON.parse(ccLines.split("\n").find((l) => l.includes('"sessionId"'))!).sessionId;
  writeFileSync(join(proj, `${sid}.jsonl`), ccLines);
  copyFileSync(join(FIX, "cc-task.json"), join(claude, "tasks", "fa0f-sess", "1.json"));
  writeFileSync(join(claude, "tasks", "fa0f-sess", ".lock"), "");
  copyFileSync(join(FIX, "pi-session.jsonl"), join(pi, "sessions", "--E--fake--", "2026-06-10T00-00-00-000Z_0199aaaa-bbbb-7000-8000-000000000001.jsonl"));
  const reg = JSON.parse(readFileSync(join(FIX, "cc-registry.json"), "utf8"));
  reg.sessionId = sid; reg.updatedAt = Date.now();
  writeFileSync(join(claude, "sessions", `${reg.pid}.json`), JSON.stringify(reg));
  return { claude, pi, sid, proj };
}

function makeStack(db: any) {
  const writer = new Writer(db, {});
  const pipeline = makePipeline(db, writer, { redactContent: false });
  return { writer, pipeline };
}

test("cold start ingests fixtures from all roots; re-run is a no-op (B9 determinism ★)", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, sid } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  const lv = new Liveness();
  const tailer = new Tailer({
    db, pipeline, liveness: lv, stampCost: () => {}, now: () => Date.now(),
    writerDepth: () => writer.depth(), writerDegraded: () => false,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 },
  });
  await tailer.start();
  await tailer.drainOnce();           // deterministic test hook: one full discovery+read cycle
  await writer.flushNow();
  const count1 = (db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c;
  expect(count1).toBeGreaterThan(5);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE session_id=? AND kind='assistant_message'").get(sid) as any).c).toBeGreaterThan(0);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE kind='task_update'").get() as any).c).toBe(1);
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE source='pi'").get() as any).c).toBeGreaterThan(2);
  expect(lv.pidFreshMs(sid, Date.now())).not.toBeNull();             // registry fed liveness
  const srow = db.raw.query("SELECT pid, transcript_path FROM sessions WHERE session_id=?").get(sid) as any;
  expect(srow.pid).toBeGreaterThan(0);
  expect(srow.transcript_path).toContain(`${sid}.jsonl`);            // §4.2a: cc-main path pinned (upsert, not no-op)
  await tailer.stop();
  // fresh tailer over the SAME db + files → zero new rows (deterministic ids + INSERT OR IGNORE)
  const tailer2 = new Tailer({ db, pipeline, liveness: lv, stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(), writerDegraded: () => false,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer2.start(); await tailer2.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(count1);
  await tailer2.stop();
  t.dispose();
}, 20_000);

test("appended lines picked up from stored offset; malformed trailing line skipped + counted", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, sid, proj } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(), writerDegraded: () => false,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce(); await writer.flushNow();
  const before = (db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c;
  appendFileSync(join(proj, `${sid}.jsonl`), JSON.stringify({ type: "ai-title", aiTitle: "fresh title", sessionId: sid }) + "\n" + "{garbage\n");
  await tailer.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(before + 1);
  expect(Number(db.getMeta("parser_malformed_lines") ?? 0)).toBeGreaterThanOrEqual(1);
  await tailer.stop(); t.dispose();
}, 20_000);

test("backpressure: writerDepth above high-water pauses reading, gap row on resume (§5.2, §6.4)", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi } = fakeHome(t);
  const { writer, pipeline } = makeStack(db);
  let depth = 50_000; // simulate a flooded writer
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => depth, writerDegraded: () => false,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 100, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce();
  expect(tailer.stats().paused).toBe(true);
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBe(0); // nothing read while paused
  depth = 0;
  await tailer.drainOnce(); await writer.flushNow();
  expect(tailer.stats().paused).toBe(false);
  expect((db.raw.query("SELECT COUNT(*) c FROM events").get() as any).c).toBeGreaterThan(0);
  expect((db.raw.query("SELECT COUNT(*) c FROM gaps WHERE reason='tailer_paused'").get() as any).c).toBe(1);
  await tailer.stop(); t.dispose();
}, 20_000);

test("admission: outside-window files unwatched; maxWatched admits newest-first with overflow stat", async () => {
  const t = tmpDir(); const db = tmpDb();
  const { claude, pi, proj } = fakeHome(t);
  const old = join(proj, "00000000-0000-4000-8000-000000000000.jsonl");
  writeFileSync(old, '{"type":"ai-title","aiTitle":"old","sessionId":"00000000-0000-4000-8000-000000000000"}\n');
  const past = (Date.now() - 90 * 86_400_000) / 1000;
  const { utimesSync } = await import("node:fs");
  utimesSync(old, past, past);                       // 90 days old, window is 30
  const { writer, pipeline } = makeStack(db);
  const tailer = new Tailer({ db, pipeline, liveness: new Liveness(), stampCost: () => {}, now: () => Date.now(), writerDepth: () => writer.depth(), writerDegraded: () => false,
    cfg: { claudeDir: claude, piDir: pi, tailWindowDays: 30, maxWatched: 2, maxLineBytes: 8 * 1024 * 1024, sweepMs: 100, pollMs: 80 } });
  await tailer.start(); await tailer.drainOnce(); await writer.flushNow();
  expect((db.raw.query("SELECT COUNT(*) c FROM events WHERE session_id='00000000-0000-4000-8000-000000000000'").get() as any).c).toBe(0);
  const st = tailer.stats();
  expect(st.watched).toBeLessThanOrEqual(2);
  expect(st.overflow).toBeGreaterThan(0);            // more candidates than maxWatched
  await tailer.stop(); t.dispose();
}, 20_000);
