import { describe, test, expect } from "vitest";
import { fmtCost, fmtTokens, fmtRelative, fmtDuration, session8 } from "../lib/format";
import { colorForKey } from "../lib/hash";

describe("formatters", () => {
  test("fmtCost shows cents precision and a $ sign", () => {
    expect(fmtCost(1.2345)).toBe("$1.23");
    expect(fmtCost(0)).toBe("$0.00");
    expect(fmtCost(null)).toBe("—");
  });
  test("fmtTokens compacts thousands", () => {
    expect(fmtTokens(950)).toBe("950");
    expect(fmtTokens(13334)).toBe("13.3k");
    expect(fmtTokens(2_500_000)).toBe("2.5M");
    expect(fmtTokens(null)).toBe("0");
  });
  test("fmtDuration renders mm:ss / h m", () => {
    expect(fmtDuration(45_000)).toBe("45s");
    expect(fmtDuration(125_000)).toBe("2m 5s");
    expect(fmtDuration(3_725_000)).toBe("1h 2m");
  });
  test("fmtRelative is stable for a fixed now", () => {
    const now = Date.parse("2026-06-11T00:00:30Z");
    expect(fmtRelative("2026-06-11T00:00:00Z", now)).toBe("30s ago");
    expect(fmtRelative("2026-06-10T23:00:00Z", now)).toBe("1h ago");
  });
  test("session8 takes the first 8 chars", () => {
    expect(session8("abcdef0123456789")).toBe("abcdef01");
  });
});

describe("identity color hash", () => {
  test("is deterministic for the same key", () => {
    expect(colorForKey("argus-dev")).toBe(colorForKey("argus-dev"));
  });
  test("different keys generally differ", () => {
    expect(colorForKey("alpha")).not.toBe(colorForKey("beta"));
  });
  test("returns an OKLCH string in the legible band", () => {
    expect(colorForKey("x")).toMatch(/^oklch\(/);
  });
});
