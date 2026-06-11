import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router";
import type { Snapshot } from "../lib/types";

// Mock the api so the singleton store's connect() resolves a snapshot offline
// (useLiveConnection runs on AppShell mount). Mirrors shell.test.tsx.
vi.mock("../lib/api", () => ({
  apiBase: "",
  getSnapshot: vi.fn(async (): Promise<Snapshot> => ({
    sessions: [], counts: {}, today: { cost_usd: 0, tok_total: 0, events: 0 }, max_rowid: 0, gaps: [],
  })),
  getUsage: vi.fn(async () => ({
    total: { cost_usd: 0, tok_in: 0, tok_out: 0, tok_cache_r: 0, tok_cache_w: 0, events: 0 },
    groups: [], incomplete: { unpriced_models: 0, unkeyed_usage_rows: 0, gaps_in_range: 0 },
  })),
  getBlocks: vi.fn(async () => ({ current: null, today: [] })),
}));

// Imported AFTER the mock so AppShell → store → sse → api uses the mock.
const { AppShell } = await import("../components/AppShell");
const { store } = await import("../store");

const flush = () => act(async () => { await new Promise<void>((r) => setTimeout(r, 0)); });

class FakeES {
  static constructed = 0;
  listeners = new Map<string, (e: any) => void>();
  constructor(public url: string) { FakeES.constructed++; }
  addEventListener(name: string, fn: (e: any) => void) { this.listeners.set(name, fn); }
  close() {}
}

// Minimal route tree: AppShell layout route + a home child and a /live child
// carrying the #live-filter input. We need AppShell MOUNTED so its global
// keydown listener attaches; the children just give navigation something to
// render and supply the focus target.
function renderShell() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<div>home-view</div>} />
          <Route path="/live" element={<input id="live-filter" placeholder="filter…" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("AppShell global key handler", () => {
  const realES = (globalThis as any).EventSource;
  beforeEach(() => {
    (globalThis as any).EventSource = FakeES as unknown as typeof EventSource;
    FakeES.constructed = 0;
    // Reset the singleton store between tests so they're hermetic.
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

  test("Ctrl-K opens the command palette", async () => {
    renderShell();
    await flush();
    expect(screen.queryByPlaceholderText("Jump to…")).toBeNull(); // closed at mount
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByPlaceholderText("Jump to…")).toBeInTheDocument();
    expect(screen.getByText(/Go to Fleet/i)).toBeInTheDocument();
  });

  test("Meta-K (mac) also opens the palette", async () => {
    renderShell();
    await flush();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByPlaceholderText("Jump to…")).toBeInTheDocument();
  });

  test("Esc closes the palette even when focus is in the palette input (Esc before the typing-return)", async () => {
    renderShell();
    await flush();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = screen.getByPlaceholderText("Jump to…") as HTMLInputElement;
    input.focus();
    // keyDown targeted at the INPUT → e.target.tagName === "INPUT" (typing=true).
    // The Escape branch sits ABOVE `if (typing) return`, so this must still close.
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByPlaceholderText("Jump to…")).toBeNull();
  });

  test("g then f navigates to Fleet (/)", async () => {
    renderShell();
    await flush();
    // Sanity: home renders at "/".
    expect(screen.getByText("home-view")).toBeInTheDocument();
    // Navigate away first so the g-f assertion is meaningful: go to /live via g l.
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "l" });
    await flush();
    expect(screen.queryByText("home-view")).toBeNull();
    expect(screen.getByPlaceholderText("filter…")).toBeInTheDocument(); // /live child
    // Now g f back to Fleet.
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "f" });
    await flush();
    expect(screen.getByText("home-view")).toBeInTheDocument();
  });

  test("? toggles the keymap overlay", async () => {
    renderShell();
    await flush();
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByText("Keyboard")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Keyboard")).toBeNull();
  });

  test("on /live, pressing / focuses the #live-filter input", async () => {
    renderShell();
    await flush();
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "l" });
    await flush();
    const filter = screen.getByPlaceholderText("filter…") as HTMLInputElement;
    expect(filter).toBeInTheDocument();
    // bare "/" outside an input → focuses #live-filter
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(filter);
  });
});
