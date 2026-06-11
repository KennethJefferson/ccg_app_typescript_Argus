import { test, expect } from "bun:test";
import { truncateToBytes, capPayload, CAPS } from "../src/caps";
test("truncateToBytes is byte-aware (multibyte safe) and suffixes", () => {
  const s = "é".repeat(100);                       // 200 bytes utf8
  const t = truncateToBytes(s, 50);
  expect(new TextEncoder().encode(t).length).toBeLessThanOrEqual(50 + 40); // content ≤50 + suffix
  expect(t).toMatch(/…\[truncated \d+ bytes\]$/);
  expect(truncateToBytes("short", 50)).toBe("short");
});
test("capPayload caps text/args/results fields per §11.3", () => {
  const big = "x".repeat(40_000);
  const p = capPayload({ prompt: big, tool_input: { args: big }, tool_response: big, note: "ok" });
  expect((p.prompt as string).length).toBeLessThan(33_000);
  expect(JSON.stringify(p.tool_input).length).toBeLessThan(17_000);
  expect((p.tool_response as string).length).toBeLessThan(33_000);
  expect(p.note).toBe("ok");
  expect(CAPS.text).toBe(32_000); expect(CAPS.args).toBe(16_000); expect(CAPS.results).toBe(32_000);
});
test("args object cap is byte-aware (emoji bypass regression)", () => {
  const p = capPayload({ tool_input: { e: "😀".repeat(7_000) } });   // ~28KB utf8, ~14k chars
  expect(new TextEncoder().encode(JSON.stringify(p.tool_input)).length).toBeLessThan(17_000);
});
test("unserializable args value does not throw", () => {
  const cyc: any = {}; cyc.self = cyc;
  const p = capPayload({ tool_input: cyc });
  expect((p.tool_input as any).__truncated).toBe(true);
  expect((p.tool_input as any).head).toBe("[unserializable]");
});
test("truncateToBytes boundary: exact size unchanged; maxBytes<=0 throws", () => {
  const s = "abc";
  expect(truncateToBytes(s, 3)).toBe("abc");
  expect(() => truncateToBytes(s, 0)).toThrow(RangeError);
});
