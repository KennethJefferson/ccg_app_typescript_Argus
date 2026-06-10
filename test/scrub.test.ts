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
