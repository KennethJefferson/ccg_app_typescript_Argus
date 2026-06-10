import { test, expect } from "bun:test";
import { scrub } from "../src/scrub";
test("masks values of secret-looking keys, recursively, counting", () => {
  const { value, count } = scrub({ api_key: "sk-123", nested: { Authorization: "Bearer x", ok: 1 }, arr: [{ password: "p" }] });
  expect((value as any).api_key).toBe("***");
  expect((value as any).nested.Authorization).toBe("***");
  expect((value as any).nested.ok).toBe(1);
  expect((value as any).arr[0].password).toBe("***");
  expect(count).toBe(3);
});
test("diamond (shared) refs are NOT marked circular; true cycles are", () => {
  const shared = { x: 1 };
  const { value } = scrub({ a: shared, b: shared });
  expect((value as any).b).toEqual({ x: 1 });
  const cyc: any = { name: "a" }; cyc.self = cyc;
  const r = scrub(cyc);
  expect((r.value as any).self).toBe("[circular]");
});
test("non-plain objects pass through untouched; top-level primitives too", () => {
  const d = new Date(0);
  const { value, count } = scrub({ when: d, token: "x" });
  expect((value as any).when).toBe(d);
  expect(count).toBe(1);
  expect(scrub("plain").value).toBe("plain");
});
