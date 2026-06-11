import { test, expect } from "bun:test";
import { tmpDb } from "./helpers";
import { lookupPricing, computeCost, seedPricing } from "../src/cost";

function db() {
  const d = tmpDb();
  seedPricing(d, [
    { pattern: "claude-fable-5", provider: "anthropic", match_kind: "exact", in_per_mtok: 5, out_per_mtok: 25, cache_r_per_mtok: 0.5, cache_w_per_mtok: 6.25, context_window: 200_000 },
    { pattern: "claude-fable-5[1m]", provider: "anthropic", match_kind: "exact", in_per_mtok: 10, out_per_mtok: 37.5, cache_r_per_mtok: 1, cache_w_per_mtok: 12.5, context_window: 1_000_000 },
    { pattern: "claude-", provider: "anthropic", match_kind: "prefix", in_per_mtok: 3, out_per_mtok: 15, cache_r_per_mtok: 0.3, cache_w_per_mtok: 3.75, context_window: 200_000 },
    { pattern: "gpt-5", provider: "openai", match_kind: "prefix", in_per_mtok: 2, out_per_mtok: 8, cache_r_per_mtok: 0.2, cache_w_per_mtok: 2, context_window: 400_000 },
  ]);
  return d;
}
test("exact match wins over prefix", () => {
  expect(lookupPricing(db(), "anthropic", "claude-fable-5")!.in_per_mtok).toBe(5);
});
test("VARIANT GUARD: [1m] suffix never falls through to base/prefix row (§7)", () => {
  const d = db();
  expect(lookupPricing(d, "anthropic", "claude-fable-5[1m]")!.in_per_mtok).toBe(10); // its own exact row
  // a DIFFERENT [1m] model with no exact row must NOT silently price via 'claude-' prefix:
  expect(lookupPricing(d, "anthropic", "claude-opus-4-8[1m]")).toBeNull();
});
test("longest prefix wins within provider scope; cross-provider never matches", () => {
  const d = db();
  expect(lookupPricing(d, "anthropic", "claude-sonnet-4-6")!.in_per_mtok).toBe(3);
  expect(lookupPricing(d, "openai", "claude-sonnet-4-6")).toBeNull();
  expect(lookupPricing(d, null, "claude-sonnet-4-6")!.in_per_mtok).toBe(3);  // null provider = any
});
test("computeCost: 4-class math; unknown model → null + 'unpriced'", () => {
  const usage = { input: 1_000_000, output: 100_000, cache_read: 2_000_000, cache_write: 500_000 };
  const c = computeCost(db(), "anthropic", "claude-fable-5", usage)!;
  expect(c.cost_usd).toBeCloseTo(5 + 2.5 + 1 + 3.125);   // 5*1 + 25*0.1 + 0.5*2 + 6.25*0.5
  expect(c.cost_source).toBe("computed");
  expect(computeCost(db(), "anthropic", "mystery-model", usage)).toEqual({ cost_usd: null, cost_source: "unpriced" });
});
test("provider scope: specific-provider row never matches a different caller provider", () => {
  const d = tmpDb();
  seedPricing(d, [{ pattern: "shared-model", provider: "anthropic", match_kind: "exact",
    in_per_mtok: 1, out_per_mtok: 1, cache_r_per_mtok: 1, cache_w_per_mtok: 1, context_window: 1 }]);
  expect(lookupPricing(d, "openai", "shared-model")).toBeNull();      // flipped OR/AND would match
  expect(lookupPricing(d, "anthropic", "shared-model")).not.toBeNull();
});
test("longest prefix wins among overlapping prefix rows", () => {
  const d = tmpDb();
  seedPricing(d, [
    { pattern: "claude-", provider: "anthropic", match_kind: "prefix", in_per_mtok: 3, out_per_mtok: 1, cache_r_per_mtok: 1, cache_w_per_mtok: 1, context_window: 1 },
    { pattern: "claude-sonnet-", provider: "anthropic", match_kind: "prefix", in_per_mtok: 7, out_per_mtok: 1, cache_r_per_mtok: 1, cache_w_per_mtok: 1, context_window: 1 },
  ]);
  expect(lookupPricing(d, "anthropic", "claude-sonnet-4-6")!.in_per_mtok).toBe(7);
});
