import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { IncompletenessBanner } from "../views/UsageView";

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
