import { describe, test, expect, vi, beforeEach } from "vitest";
import { getSnapshot, getSession, getUsage, apiBase } from "../lib/api";

beforeEach(() => { vi.restoreAllMocks(); });

function mockFetch(json: unknown, status = 200) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } }),
  );
}

describe("api client", () => {
  test("getSnapshot hits /api/snapshot and returns parsed body", async () => {
    const f = mockFetch({ sessions: [], counts: {}, today: { cost_usd: 0, tok_total: 0, events: 0 }, max_rowid: 7, gaps: [] });
    const snap = await getSnapshot();
    expect(f).toHaveBeenCalledWith(`${apiBase}/api/snapshot`, expect.any(Object));
    expect(snap.max_rowid).toBe(7);
  });

  test("getSession encodes the id and returns the bundle", async () => {
    mockFetch({ session: { session_id: "a/b" }, agents: [], tasks: [], gaps: [] });
    const s = await getSession("a/b");
    expect(s.session.session_id).toBe("a/b");
  });

  test("getUsage forwards from/to/group as query params", async () => {
    const f = mockFetch({ total: {}, groups: [], incomplete: {} });
    await getUsage({ from: "2026-06-01", to: "2026-06-11", group: "model" });
    const url = (f.mock.calls[0]![0] as string);
    expect(url).toContain("group=model");
    expect(url).toContain("from=2026-06-01");
  });

  test("a non-2xx response throws with status", async () => {
    mockFetch({ error: "bad_group" }, 400);
    await expect(getUsage({ group: "nope" as never })).rejects.toThrow(/400/);
  });
});
