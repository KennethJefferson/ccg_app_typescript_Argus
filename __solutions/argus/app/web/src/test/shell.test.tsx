import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router";
import type { Snapshot } from "../lib/types";
import { IconRail } from "../components/IconRail";

describe("IconRail", () => {
  test("renders the five nav destinations", () => {
    render(<MemoryRouter><IconRail /></MemoryRouter>);
    for (const label of ["Fleet", "Live", "Usage", "Status", "Settings"]) {
      expect(screen.getByRole("link", { name: new RegExp(label, "i") })).toBeInTheDocument();
    }
  });
  test("the wordmark ARGUS is present", () => {
    render(<MemoryRouter><IconRail /></MemoryRouter>);
    expect(screen.getByText("ARGUS")).toBeInTheDocument();
  });
});

// ── AppShell as a persistent layout route ─────────────────────────────────
// Mock the api so the singleton store's connect() resolves a snapshot instead
// of hitting the network, and count EventSource constructions to prove the
// live connection is established ONCE for the whole app — not per navigation.
vi.mock("../lib/api", () => ({
  apiBase: "",
  getSnapshot: vi.fn(async (): Promise<Snapshot> => ({
    sessions: [], counts: {}, today: { cost_usd: 0, tok_total: 0, events: 0 }, max_rowid: 0, gaps: [],
  })),
  // UsageView (rendered on /usage nav) fetches these on mount — stub them so the
  // Outlet swap test exercises real UsageView render instead of crashing on undefined.
  getUsage: vi.fn(async () => ({
    total: { cost_usd: 0, tok_in: 0, tok_out: 0, tok_cache_r: 0, tok_cache_w: 0, events: 0 },
    groups: [], incomplete: { unpriced_models: 0, unkeyed_usage_rows: 0, gaps_in_range: 0 },
  })),
  getBlocks: vi.fn(async () => ({ current: null, today: [] })),
}));

// Imported AFTER the mock so AppShell → store → sse → api uses the mock.
const { AppShell } = await import("../components/AppShell");
const { FleetView } = await import("../views/FleetView");
const { UsageView } = await import("../views/UsageView");
const { store } = await import("../store");

const flush = () => act(async () => { await new Promise<void>((r) => setTimeout(r, 0)); });

class FakeES {
  static constructed = 0;
  listeners = new Map<string, (e: any) => void>();
  constructor(public url: string) { FakeES.constructed++; }
  addEventListener(name: string, fn: (e: any) => void) { this.listeners.set(name, fn); }
  close() {}
}

describe("AppShell layout route", () => {
  const realES = (globalThis as any).EventSource;
  beforeEach(() => {
    (globalThis as any).EventSource = FakeES as unknown as typeof EventSource;
    FakeES.constructed = 0;
    // Reset the singleton store between tests so they're hermetic — both drive
    // the same imported `store`, and nothing else resets its mutable state.
    store.state.sessions.clear();
    store.state.events.length = 0;
    store.state.counts = {};
    store.state.today = { cost_usd: 0, tok_total: 0, events: 0 };
    store.state.gaps = [];
    store.state.cursor = 0;
    store.state.connected = false;
    store.state.serverRunId = null;
    store.state.version = 0;
  });
  afterEach(() => {
    vi.clearAllMocks();
    (globalThis as any).EventSource = realES;
  });

  test("Outlet renders the matched child INSIDE the shell (rail + child together)", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<FleetView />} />
            <Route path="/usage" element={<UsageView />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await flush();
    // shell chrome (IconRail wordmark) AND the routed child both present →
    // AppShell wraps the child via <Outlet/>.
    expect(screen.getByText("ARGUS")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Fleet/i })).toBeInTheDocument();
    expect(screen.getByText("Active now")).toBeInTheDocument(); // FleetView 4-up header in <main>
  });

  test("navigating between routes keeps ONE persistent SSE connection (shell mounts once)", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<FleetView />} />
            <Route path="/usage" element={<UsageView />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await flush(); // connect() awaits getSnapshot() before constructing EventSource

    expect(FakeES.constructed).toBe(1);            // one connection at mount
    expect(screen.getByText("Active now")).toBeInTheDocument(); // FleetView mounted

    // client-side navigate to /usage via the rail link (same router, shell stays mounted)
    fireEvent.click(screen.getByRole("link", { name: /Usage/i }));
    await flush();

    expect(screen.getByText("by day")).toBeInTheDocument(); // Outlet swapped to UsageView (group tab is a stable UsageView marker)
    expect(screen.queryByText("Active now")).not.toBeInTheDocument(); // old child (FleetView) unmounted
    expect(FakeES.constructed).toBe(1);            // STILL one — no reconnect on nav
  });
});
