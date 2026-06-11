import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SourceBadge } from "../components/SourceBadge";

describe("SourceBadge (shared by Fleet card + Session detail header)", () => {
  test("renders the source text and tints via color-mix (regression: not var()+alpha or bare hex)", () => {
    render(<SourceBadge source="cc" />);
    const badge = screen.getByText("cc");
    // jsdom can't compute color-mix; read the INLINE style attribute. A regression
    // to `var(--…)22` or a bare hex would drop "color-mix" here.
    expect(badge.style.background).toContain("color-mix");
  });
  test("unknown source still renders its text (fallback color, no crash)", () => {
    render(<SourceBadge source="zz" />);
    expect(screen.getByText("zz")).toBeInTheDocument();
  });
});
