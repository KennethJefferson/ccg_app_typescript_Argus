import { describe, test, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EventRow } from "../views/EventRow";
import { summarize } from "../lib/kinds";
import type { EventRow as Ev } from "../lib/types";

const ev = (payload: unknown, over: Partial<Ev> = {}): Ev =>
  ({ id: 1, event_id: "1", source: "cc", source_app: "a", session_id: "sess-abcdef12",
     agent_id: null, seq: null, ts: "2026-06-11T00:00:00Z", kind: "tool_start",
     name: "Bash", model: null, tok_in: null, tok_out: null, tok_cache_r: null, tok_cache_w: null,
     cost_usd: null, cost_source: null, ingest_path: "hook", payload, ...over });

describe("EventRow expandable payload (§9.2 row anatomy)", () => {
  test("payload <pre> is absent until the row is expanded", () => {
    render(<EventRow e={ev({ marker_key: "marker_value_xyz" })} />);
    // collapsed: the serialized payload is not in the DOM
    expect(screen.queryByText(/marker_value_xyz/)).toBeNull();
  });

  test("clicking the toggle reveals the JSON payload, clicking again hides it", () => {
    render(<EventRow e={ev({ marker_key: "marker_value_xyz" })} />);
    const toggle = screen.getByRole("button", { name: "▸" });
    fireEvent.click(toggle);
    expect(screen.getByText(/marker_value_xyz/)).toBeInTheDocument();
    // toggle label flips to ▾ when open
    fireEvent.click(screen.getByRole("button", { name: "▾" }));
    expect(screen.queryByText(/marker_value_xyz/)).toBeNull();
  });
});

describe("summarize (§9.2 kind summaries)", () => {
  test("tool_start/tool_end prefer the event name", () => {
    expect(summarize("tool_start", "Bash", {})).toBe("Bash");
    expect(summarize("tool_end", null, { tool_name: "Read" })).toBe("Read");
  });
  test("user_prompt truncates the prompt text to 120 chars", () => {
    const long = "x".repeat(200);
    expect(summarize("user_prompt", null, { prompt: long })).toBe("x".repeat(120));
  });
  test("unknown kind falls back to name then kind", () => {
    expect(summarize("mystery_kind", "labelled", {})).toBe("labelled");
    expect(summarize("mystery_kind", null, {})).toBe("mystery_kind");
  });
});
