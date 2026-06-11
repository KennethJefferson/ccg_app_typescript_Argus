import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { SessionCard } from "../views/SessionCard";
import type { SessionRow } from "../lib/types";

const mk = (id: string, status: SessionRow["status"], inferred: 0 | 1 | null = 0): SessionRow =>
  ({ session_id: id, source: "cc", source_app: "a", cwd: null, transcript_path: null, pid: null,
     started_at: null, last_event_at: "2026-06-11T00:00:00Z", ended_at: null, status,
     status_changed_at: null, attention_since: null, attention_inferred: inferred,
     session_version: 1, model_last: null, context_used: null, context_window: null,
     context_pct: null, title: null, git_branch: null, tok_in: null, tok_out: null,
     tok_cache_r: null, tok_cache_w: null, cost_usd: null, tool_count: null, error_count: null,
     compaction_count: null });

const renderCard = (s: SessionRow) =>
  render(<MemoryRouter><SessionCard s={s} /></MemoryRouter>);

describe("SessionCard inferred tick (§9.2 / K2 visual)", () => {
  test("inferred needs_you (attention_inferred===1) shows the inferred tick", () => {
    renderCard(mk("i", "needs_you", 1));
    expect(screen.getByText(/inferred/i)).toBeInTheDocument();
  });
  test("confirmed needs_you (attention_inferred===0) shows NO inferred tick", () => {
    renderCard(mk("c", "needs_you", 0));
    expect(screen.queryByText(/inferred/i)).toBeNull();
  });
  test("null attention_inferred is confirmed — no inferred tick", () => {
    renderCard({ ...mk("n", "needs_you"), attention_inferred: null });
    expect(screen.queryByText(/inferred/i)).toBeNull();
  });
});

describe("SessionCard source badge tint", () => {
  test("badge background uses color-mix (regression: not invalid var()+alpha)", () => {
    renderCard(mk("sid-1", "working")); // source:"cc" → badge text "cc"
    const badge = screen.getByText("cc");
    // Read the INLINE style attribute (jsdom can't compute color-mix). A
    // regression to `var(--…)22` or a bare hex would drop "color-mix" here.
    expect(badge.style.background).toContain("color-mix");
  });
});
