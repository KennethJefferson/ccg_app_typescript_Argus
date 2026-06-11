import { describe, test, expect } from "bun:test";
import { openDb, type ArgusDb } from "../src/db";
import { Tailer } from "../src/tail/tailer";
import { makePipeline } from "../src/pipeline";
import { Writer } from "../src/writer";
import { Liveness } from "../src/liveness";

class ProbeTailer extends Tailer {
  processed = 0;
  setDirty(paths: string[]) { (this as any).dirty = new Set(paths); }
  stubProcessFile() { (this as any).processFile = () => { this.processed++; }; }
  callDrain(): Promise<void> { return (this as any).drain(); }
}

function makeTailer(db: ArgusDb): ProbeTailer {
  const writer = new Writer(db, { flushMs: 5 });
  const pipeline = makePipeline(db, writer, { redactContent: false });
  const t = new ProbeTailer({
    db, pipeline, liveness: new Liveness(), now: () => Date.now(),
    stampCost: () => {}, writerDepth: () => 0,
    cfg: { claudeDir: null, piDir: null, tailWindowDays: 30, maxWatched: 5000, maxLineBytes: 8_000_000 },
  });
  t.stubProcessFile();
  return t;
}

describe("tailer drain yields to the event loop (B15)", () => {
  test("a macrotask queued before drain() runs BEFORE drain finishes draining a large set", async () => {
    const db = openDb(":memory:");
    const t = makeTailer(db);
    t.setDirty(Array.from({ length: 600 }, (_, i) => `/x/${i}.jsonl`));

    let macrotaskRanAtProcessed = -1;
    setTimeout(() => { macrotaskRanAtProcessed = t.processed; }, 0);

    await t.callDrain();
    await new Promise((r) => setTimeout(r, 0)); // let the macrotask run if it hasn't

    expect(t.processed).toBe(600);                              // everything drained
    expect(macrotaskRanAtProcessed).toBeGreaterThanOrEqual(0);  // it ran
    expect(macrotaskRanAtProcessed).toBeLessThan(600);          // mid-drain → yield happened
    db.raw.close();
  });
});
