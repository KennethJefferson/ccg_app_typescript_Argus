import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { UsageResponse } from "../lib/types";

vi.mock("../lib/api", () => ({
  getUsage: vi.fn(),
  getBlocks: vi.fn(async () => ({ current: null, today: [] })),
}));

import { IncompletenessBanner, UsageView } from "../views/UsageView";
import { getUsage } from "../lib/api";

describe("incompleteness banner (§9.2)", () => {
  test("shows when unpriced rows present", () => {
    render(<IncompletenessBanner incomplete={{ unpriced_models: 2, unkeyed_usage_rows: 0, gaps_in_range: 0 }} />);
    expect(screen.getByText(/unpriced/i)).toBeInTheDocument();
  });
  test("shows when gaps in range", () => {
    render(<IncompletenessBanner incomplete={{ unpriced_models: 0, unkeyed_usage_rows: 0, gaps_in_range: 3 }} />);
    expect(screen.getByText(/gap/i)).toBeInTheDocument();
  });
  test("renders nothing when complete", () => {
    const { container } = render(<IncompletenessBanner incomplete={{ unpriced_models: 0, unkeyed_usage_rows: 0, gaps_in_range: 0 }} />);
    expect(container.firstChild).toBeNull();
  });
});

// A controllable deferred so we can resolve the two getUsage calls OUT OF ORDER.
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const mkUsage = (groupKey: string): UsageResponse => ({
  total: { cost_usd: 0, tok_in: 0, tok_out: 0, tok_cache_r: 0, tok_cache_w: 0, events: 0 },
  groups: [{ key: groupKey, cost_usd: 0, tok_total: 0, events: 0 }],
  incomplete: { unpriced_models: 0, unkeyed_usage_rows: 0, gaps_in_range: 0 },
});

describe("UsageView getUsage stale-response race (live-guard)", () => {
  beforeEach(() => { vi.mocked(getUsage).mockReset(); });
  afterEach(() => { vi.clearAllMocks(); });

  test("a stale getUsage response (resolving LAST) is dropped; newest wins", async () => {
    const first = deferred<UsageResponse>();   // mount call (group=day) — resolves "old", LATE
    const second = deferred<UsageResponse>();   // post-click call (group=model) — resolves "new", FIRST
    vi.mocked(getUsage)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    render(<UsageView />);
    expect(getUsage).toHaveBeenCalledTimes(1);

    // Trigger the second fetch by switching group — unmounts the first effect (live=false).
    fireEvent.click(screen.getByText("by model"));
    expect(getUsage).toHaveBeenCalledTimes(2);

    // Newer (second) request resolves FIRST, stale (first) resolves LAST.
    await act(async () => { second.resolve(mkUsage("new")); });
    await act(async () => { first.resolve(mkUsage("old")); });

    // The live-guard must have dropped the stale "old"; only "new" is in the DOM.
    expect(screen.getByText("new")).toBeInTheDocument();
    expect(screen.queryByText("old")).toBeNull();
  });
});
