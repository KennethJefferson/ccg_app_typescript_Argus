import { describe, test, expect, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { dirSize, projectedDaysToLimit } from "../src/disk";

const tmps: string[] = [];
function tmp(): string { const d = mkdtempSync(join(tmpdir(), "argus-dk-")); tmps.push(d); return d; }
afterEach(() => { for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("disk surfacing (§10.4)", () => {
  test("dirSize sums file sizes in a dir (0 for missing)", () => {
    const d = tmp();
    writeFileSync(join(d, "a"), "12345");        // 5 bytes
    writeFileSync(join(d, "b"), "1234567890");   // 10 bytes
    expect(dirSize(d)).toBe(15);
    expect(dirSize("/no/such/dir")).toBe(0);
  });

  test("projectedDaysToLimit: null when no limit or zero growth; positive estimate otherwise", () => {
    expect(projectedDaysToLimit(100, null, 10)).toBeNull();      // no limit
    expect(projectedDaysToLimit(100, 1000, 0)).toBeNull();       // zero growth → never
    expect(projectedDaysToLimit(100, 1000, 90)).toBe(10);        // 900 headroom / 90 = 10
    expect(projectedDaysToLimit(2000, 1000, 90)).toBe(0);        // already over → 0
  });
});
