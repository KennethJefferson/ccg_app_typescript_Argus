import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ContextGauge } from "../components/ContextGauge";
import { StatChip } from "../components/StatChip";
import { GapBand } from "../components/GapBand";

describe("ContextGauge", () => {
  test("amber at >=75% and red at >=90% (§9.2 amber/red fuel gauge)", () => {
    const { rerender } = render(<ContextGauge pct={50} />);
    expect(screen.getByTestId("gauge").getAttribute("data-level")).toBe("ok");
    rerender(<ContextGauge pct={80} />);
    expect(screen.getByTestId("gauge").getAttribute("data-level")).toBe("warn");
    rerender(<ContextGauge pct={95} />);
    expect(screen.getByTestId("gauge").getAttribute("data-level")).toBe("crit");
  });
  test("renders nothing meaningful for null pct", () => {
    render(<ContextGauge pct={null} />);
    expect(screen.getByTestId("gauge").getAttribute("data-level")).toBe("unknown");
  });
});

describe("StatChip provenance dot", () => {
  test("shows computed/reported/unpriced provenance", () => {
    render(<StatChip label="cost" value="$1.23" provenance="unpriced" />);
    expect(screen.getByTitle(/unpriced/i)).toBeInTheDocument();
  });
});

describe("GapBand", () => {
  test("renders the reason and a hatched marker", () => {
    render(<GapBand from="2026-06-11T00:00:00Z" to="2026-06-11T00:05:00Z" reason="collector_down" />);
    expect(screen.getByText(/collector_down/)).toBeInTheDocument();
    expect(screen.getByTestId("gapband").className).toContain("gap-hatch");
  });
});
